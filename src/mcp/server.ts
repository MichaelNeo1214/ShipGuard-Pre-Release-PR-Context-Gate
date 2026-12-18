import API, { route } from '@forge/api';
import { createHash, timingSafeEqual } from 'crypto';
import { getTeamworkGraphContext } from '../services/teamworkGraph';
import { scoreRisk } from '../services/riskScorer';
import {
  JsonRpcRequest,
  JsonRpcSuccessResponse,
  JsonRpcErrorResponse,
  McpTool,
  McpToolCallParams,
} from '../types/shipguard';
import {
  SHIPGUARD_MCP_BEARER_TOKEN,
  MCP_PROTOCOL_VERSION,
  MCP_MIN_BEARER_TOKEN_LENGTH,
  MCP_MAX_REQUEST_BODY_BYTES,
} from '../config/constants';
import {
  assertIssueKey,
  assertOptionalAccountId,
  sanitizeSummary,
  untrustedText,
  ValidationError,
  UNTRUSTED_CONTENT_NOTICE,
} from '../security/validation';
import { WebTriggerRequest, WebTriggerResponse } from '@forge/api';
import { sanitizeObject } from '../utils/inputValidation';

/* ======================================================================== */
/* JSON-RPC helpers                                                         */
/* ======================================================================== */

function successResponse(id: string | number, result: unknown): JsonRpcSuccessResponse {
  return { jsonrpc: '2.0', id, result };
}

function errorResponse(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown
): JsonRpcErrorResponse {
  return {
    jsonrpc: '2.0',
    id: id as string | number,
    error: { code, message, data },
  };
}

function mcpContentResult(text: string): unknown {
  return {
    content: [{ type: 'text', text }],
    isError: false,
  };
}

/* ======================================================================== */
/* MCP tool definitions                                                     */
/* ======================================================================== */

const MCP_TOOLS: McpTool[] = [
  {
    name: 'shipguard_check_pr_context',
    description:
      'Evaluates release confidence for a branch/issue key before pushing.',
    inputSchema: {
      type: 'object',
      properties: {
        issueKey: {
          type: 'string',
          description: 'Jira issue key (e.g. PROJ-123)',
        },
      },
      required: ['issueKey'],
    },
  },
  {
    name: 'shipguard_get_blocking_graph',
    description:
      'Returns upstream blockers and stale Confluence ADRs for an issue.',
    inputSchema: {
      type: 'object',
      properties: {
        issueKey: {
          type: 'string',
          description: 'Jira issue key (e.g. PROJ-123)',
        },
      },
      required: ['issueKey'],
    },
  },
  {
    name: 'shipguard_trigger_mitigation',
    description: 'Creates a mitigation task directly from the developer IDE.',
    inputSchema: {
      type: 'object',
      properties: {
        parentIssueKey: {
          type: 'string',
          description: 'Parent Jira issue key',
        },
        summary: {
          type: 'string',
          description: 'Mitigation subtask summary',
        },
        ownerAccountId: {
          type: 'string',
          description: 'Component owner account ID (optional)',
        },
      },
      required: ['parentIssueKey', 'summary'],
    },
  },
];

/* ======================================================================== */
/* Tool handlers                                                            */
/* ======================================================================== */

async function handleCheckPrContext(args: Record<string, unknown>): Promise<unknown> {
  const issueKey = assertIssueKey(args.issueKey);
  const context = await getTeamworkGraphContext(issueKey);
  const analysis = scoreRisk(context);
  return mcpContentResult(
    JSON.stringify(
      {
        issueKey: analysis.issueKey,
        score: analysis.score,
        tier: analysis.tier,
        safeToShip: analysis.tier === 'SAFE_TO_SHIP',
        signals: analysis.breakdown.signals.map((s) => ({
          ...s,
          reason: untrustedText(s.reason),
          evidence: s.evidence.map(untrustedText),
        })),
        mitigations: analysis.mitigations.map((m) => ({
          ...m,
          step: untrustedText(m.step),
          citation: untrustedText(m.citation),
        })),
        generatedAt: analysis.generatedAt,
        notice: UNTRUSTED_CONTENT_NOTICE,
      },
      null,
      2
    )
  );
}

async function handleGetBlockingGraph(args: Record<string, unknown>): Promise<unknown> {
  const issueKey = assertIssueKey(args.issueKey);
  const context = await getTeamworkGraphContext(issueKey);
  return mcpContentResult(
    JSON.stringify(
      {
        issueKey,
        blockers: context.blockers
          .filter((b) => b.issue.statusCategory !== 'Done')
          .map((b) => ({
            key: b.issue.key,
            summary: untrustedText(b.issue.summary),
            status: b.issue.status,
            statusCategory: b.issue.statusCategory,
            direction: b.direction,
            relationship: b.relationship,
            url: b.issue.url,
          })),
        staleAdrs: context.contextDrift
          .filter((d) => d.isStale)
          .map((d) => ({
            pageId: d.page.pageId,
            title: untrustedText(d.page.title),
            spaceKey: d.page.spaceKey,
            url: d.page.url,
            driftDays: d.driftDays,
            ticketCreated: d.ticketCreated,
            pageLastModified: d.pageLastModified,
          })),
        notice: UNTRUSTED_CONTENT_NOTICE,
      },
      null,
      2
    )
  );
}

async function handleTriggerMitigation(args: Record<string, unknown>): Promise<unknown> {
  const parentIssueKey = assertIssueKey(args.parentIssueKey, 'parentIssueKey');
  const summary = sanitizeSummary(args.summary);
  const ownerAccountId = assertOptionalAccountId(args.ownerAccountId);

  const context = await getTeamworkGraphContext(parentIssueKey);
  const analysis = scoreRisk(context);

  const parentResponse = await API.asApp().requestJira(
    route`/rest/api/3/issue/${parentIssueKey}?fields=id,key,project`
  );
  if (!parentResponse.ok) {
    throw new ValidationError('Parent issue not found or not accessible');
  }
  const parentJson = (await parentResponse.json()) as {
    id: string;
    key: string;
    fields: { project: { key: string; id: string } };
  };

  const fields: Record<string, unknown> = {
    project: { key: parentJson.fields.project.key },
    summary,
    issuetype: { name: 'Sub-task' },
    parent: { id: parentJson.id },
    description: {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Auto-created by ShipGuard mitigation gate from IDE. Resolve before shipping.',
            },
          ],
        },
      ],
    },
  };

  if (ownerAccountId) {
    fields['assignee'] = { accountId: ownerAccountId };
  }

  const createResponse = await API.asApp().requestJira(
    route`/rest/api/3/issue`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
    }
  );

  if (!createResponse.ok) {
    throw new Error(`Jira rejected subtask creation (HTTP ${createResponse.status})`);
  }
  const createJson = (await createResponse.json()) as {
    id: string;
    key: string;
  };

  return mcpContentResult(
    JSON.stringify(
      {
        subtaskKey: createJson.key,
        success: true,
        score: analysis.score,
        tier: analysis.tier,
      },
      null,
      2
    )
  );
}

/* ======================================================================== */
/* Bearer token verification                                                */
/* ======================================================================== */

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Fail-closed bearer check. If the token variable is unset or too short the
 * endpoint rejects every request instead of silently becoming public.
 * Both sides are hashed first so timingSafeEqual always compares equal-length
 * buffers and the comparison time does not reveal the token length.
 */
function verifyBearerToken(headers: WebTriggerRequest['headers']): boolean {
  const expected = SHIPGUARD_MCP_BEARER_TOKEN;
  if (!expected || expected.length < MCP_MIN_BEARER_TOKEN_LENGTH) {
    console.error('SHIPGUARD_MCP_BEARER_TOKEN is missing or too short; rejecting MCP request.');
    return false;
  }
  const raw = headers?.authorization ?? headers?.Authorization;
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (typeof header !== 'string') {
    return false;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) {
    return false;
  }
  return timingSafeEqual(sha256(match[1]), sha256(expected));
}

const JSON_HEADERS = { 'Content-Type': ['application/json'] };

/* ======================================================================== */
/* Parse JSON-RPC request from string body                                  */
/* ======================================================================== */

function parseJsonRpcRequest(body: string): { request: JsonRpcRequest | null; error: WebTriggerResponse | null } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return {
      request: null,
      error: {
        statusCode: 400,
        body: JSON.stringify(errorResponse(null, -32700, 'Parse error')),
        headers: { 'Content-Type': ['application/json'] },
      },
    };
  }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    // Prototype pollution guard: strip __proto__ / constructor / prototype keys
    parsed = sanitizeObject(parsed as Record<string, unknown>);
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    (parsed as Record<string, unknown>).jsonrpc !== '2.0' ||
    typeof (parsed as Record<string, unknown>).method !== 'string' ||
    // id is required except for JSON-RPC notifications (e.g. notifications/initialized)
    (typeof (parsed as Record<string, unknown>).id === 'undefined' &&
      !String((parsed as Record<string, unknown>).method).startsWith('notifications/'))
  ) {
    return {
      request: null,
      error: {
        statusCode: 400,
        body: JSON.stringify(errorResponse(null, -32600, 'Invalid Request')),
        headers: { 'Content-Type': ['application/json'] },
      },
    };
  }

  return { request: parsed as JsonRpcRequest, error: null };
}

/* ======================================================================== */
/* Main webtrigger handler                                                  */
/* ======================================================================== */

export async function mcpHandler(
  req: WebTriggerRequest
): Promise<WebTriggerResponse> {
  // Fail-closed authentication
  if (!verifyBearerToken(req.headers)) {
    return {
      statusCode: 401,
      body: JSON.stringify({ error: 'Unauthorized' }),
      headers: { ...JSON_HEADERS, 'WWW-Authenticate': ['Bearer'] },
    };
  }

  if (req.method !== 'POST') {
    return {
      statusCode: 405,
      body: JSON.stringify({ error: 'Method Not Allowed' }),
      headers: { ...JSON_HEADERS, Allow: ['POST'] },
    };
  }

  const body = typeof req.body === 'string' ? req.body : '';
  if (Buffer.byteLength(body, 'utf8') > MCP_MAX_REQUEST_BODY_BYTES) {
    return {
      statusCode: 413,
      body: JSON.stringify(errorResponse(null, -32600, 'Request too large')),
      headers: JSON_HEADERS,
    };
  }

  const { request, error } = parseJsonRpcRequest(body);
  if (error || !request) {
    return error ?? {
      statusCode: 400,
      body: JSON.stringify(errorResponse(null, -32600, 'Invalid Request')),
      headers: { 'Content-Type': ['application/json'] },
    };
  }

  const { id, method, params } = request;

  try {
    let result: unknown;

    switch (method) {
      case 'initialize':
        result = {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: {},
          },
          serverInfo: {
            name: 'shipguard',
            version: '1.0.0',
          },
        };
        break;

      case 'notifications/initialized':
        // MCP client notification — acknowledge with 202, no JSON-RPC response required
        return {
          statusCode: 202,
          body: '',
          headers: { 'Content-Type': ['application/json'] },
        };

      case 'tools/list':
        result = { tools: MCP_TOOLS };
        break;

      case 'tools/call': {
        const toolParams = params as McpToolCallParams | undefined;
        if (
          !toolParams ||
          typeof toolParams.name !== 'string' ||
          (toolParams.arguments !== undefined &&
            (typeof toolParams.arguments !== 'object' ||
              toolParams.arguments === null ||
              Array.isArray(toolParams.arguments)))
        ) {
          throw new ValidationError('Invalid tools/call params');
        }
        const toolArgs = (toolParams.arguments ?? {}) as Record<string, unknown>;

        switch (toolParams.name) {
          case 'shipguard_check_pr_context':
            result = await handleCheckPrContext(toolArgs);
            break;
          case 'shipguard_get_blocking_graph':
            result = await handleGetBlockingGraph(toolArgs);
            break;
          case 'shipguard_trigger_mitigation':
            result = await handleTriggerMitigation(toolArgs);
            break;
          default:
            throw new ValidationError('Unknown tool');
        }
        break;
      }

      default:
        return {
          statusCode: 200,
          body: JSON.stringify(errorResponse(id, -32601, 'Method not found')),
          headers: JSON_HEADERS,
        };
    }

    return {
      statusCode: 200,
      body: JSON.stringify(successResponse(id, result)),
      headers: { 'Content-Type': ['application/json'] },
    };
  } catch (err) {
    if (err instanceof ValidationError) {
      return {
        statusCode: 200,
        body: JSON.stringify(errorResponse(id, -32602, err.message)),
        headers: JSON_HEADERS,
      };
    }
    // Log details server-side only; never echo internal errors to the caller.
    console.error('ShipGuard MCP internal error', err);
    return {
      statusCode: 500,
      body: JSON.stringify(errorResponse(id, -32603, 'Internal error')),
      headers: JSON_HEADERS,
    };
  }
}
