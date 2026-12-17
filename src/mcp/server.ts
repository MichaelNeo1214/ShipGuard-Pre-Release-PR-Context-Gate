import API, { route } from '@forge/api';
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
import { WebTriggerRequest, WebTriggerResponse } from '@forge/api';
import { sanitizeObject } from '../utils/inputValidation';
import crypto from 'crypto';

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
/* Bearer token verification (fail-closed + timing-safe)                   */
/* ======================================================================== */

/**
 * Validates MCP bearer token configuration at load time.
 * Returns the configured token bytes, or null if no token is configured.
 */
function getConfiguredToken(): Buffer | null {
  if (!SHIPGUARD_MCP_BEARER_TOKEN || SHIPGUARD_MCP_BEARER_TOKEN.length === 0) {
    return null;
  }
  if (SHIPGUARD_MCP_BEARER_TOKEN.length < MCP_MIN_BEARER_TOKEN_LENGTH) {
    return null;
  }
  return Buffer.from(SHIPGUARD_MCP_BEARER_TOKEN, 'utf8');
}

const CONFIGURED_TOKEN: Buffer | null = getConfiguredToken();

/**
 * Performs timing-safe comparison of the provided bearer token against the
 * configured token. Returns true only if tokens match exactly and a token
 * is configured. Fail-closed: missing/short configured token => always false.
 */
function verifyBearerToken(
  headers: WebTriggerRequest['headers']
): boolean {
  const configured = CONFIGURED_TOKEN;
  if (!configured) {
    // No valid token configured — fail closed, reject all requests
    return false;
  }

  const auth = headers.authorization;
  const headerToken = Array.isArray(auth) ? auth[0] : auth;
  if (!headerToken || typeof headerToken !== 'string') {
    return false;
  }

  const bearerPrefix = 'Bearer ';
  if (!headerToken.startsWith(bearerPrefix)) {
    return false;
  }

  const provided = Buffer.from(headerToken.slice(bearerPrefix.length), 'utf8');

  // Length-constant comparison to prevent timing side-channels
  if (provided.length !== configured.length) {
    return false;
  }

  return crypto.timingSafeEqual(provided, configured);
}

/* ======================================================================== */
/* Payload size limit                                                       */
/* ======================================================================== */

function checkPayloadSize(body: unknown): WebTriggerResponse | null {
  const size = Buffer.byteLength(JSON.stringify(body), 'utf8');
  if (size > MCP_MAX_REQUEST_BODY_BYTES) {
    return {
      statusCode: 413,
      body: JSON.stringify(
        errorResponse(null, -32600, 'Request entity too large')
      ),
      headers: { 'Content-Type': ['application/json'] },
    };
  }
  return null;
}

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

  // Prototype pollution guard: sanitize before use
  parsed = sanitizeObject(parsed as Record<string, unknown>);

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    (parsed as Record<string, unknown>).jsonrpc !== '2.0' ||
    typeof (parsed as Record<string, unknown>).id === 'undefined' ||
    typeof (parsed as Record<string, unknown>).method !== 'string'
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
/* Generic error response (no internal leak)                                */
/* ======================================================================== */

function genericInternalError(id: string | number | null): WebTriggerResponse {
  return {
    statusCode: 500,
    body: JSON.stringify(errorResponse(id, -32603, 'Internal error')),
    headers: { 'Content-Type': ['application/json'] },
  };
}

/* ======================================================================== */
/* Tool handlers                                                            */
/* ======================================================================== */

async function handleCheckPrContext(args: Record<string, unknown>): Promise<unknown> {
  const issueKey = String(args.issueKey);
  const context = await getTeamworkGraphContext(issueKey);
  const analysis = scoreRisk(context);
  return mcpContentResult(
    JSON.stringify(
      {
        issueKey: analysis.issueKey,
        score: analysis.score,
        tier: analysis.tier,
        safeToShip: analysis.tier === 'SAFE_TO_SHIP',
        signals: analysis.breakdown.signals,
        mitigations: analysis.mitigations,
        generatedAt: analysis.generatedAt,
      },
      null,
      2
    )
  );
}

async function handleGetBlockingGraph(args: Record<string, unknown>): Promise<unknown> {
  const issueKey = String(args.issueKey);
  const context = await getTeamworkGraphContext(issueKey);
  return mcpContentResult(
    JSON.stringify(
      {
        issueKey,
        blockers: context.blockers
          .filter((b) => b.issue.statusCategory !== 'Done')
          .map((b) => ({
            key: b.issue.key,
            summary: b.issue.summary,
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
            title: d.page.title,
            spaceKey: d.page.spaceKey,
            url: d.page.url,
            driftDays: d.driftDays,
            ticketCreated: d.ticketCreated,
            pageLastModified: d.pageLastModified,
          })),
      },
      null,
      2
    )
  );
}

async function handleTriggerMitigation(args: Record<string, unknown>): Promise<unknown> {
  const parentIssueKey = String(args.parentIssueKey);
  const summary = String(args.summary);
  const ownerAccountId = args.ownerAccountId
    ? String(args.ownerAccountId)
    : undefined;

  const context = await getTeamworkGraphContext(parentIssueKey);
  const analysis = scoreRisk(context);

  const parentResponse = await API.asApp().requestJira(
    route`/rest/api/3/issue/${parentIssueKey}?fields=id,key,project`
  );
  const parentJson = (await parentResponse.json()) as {
    id: string;
    key: string;
    project: { key: string; id: string };
  };

  const fields: Record<string, unknown> = {
    project: { key: parentJson.project.key },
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
      headers: { 'Content-Type': ['application/json'] },
    };
  }

  // Payload size limit (DoS protection)
  const sizeCheck = checkPayloadSize(req.body);
  if (sizeCheck) {
    return sizeCheck;
  }

  const { request, error } = parseJsonRpcRequest(req.body);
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
        if (!toolParams || typeof toolParams.name !== 'string') {
          throw new Error('Invalid tools/call params');
        }

        switch (toolParams.name) {
          case 'shipguard_check_pr_context':
            result = await handleCheckPrContext(
              toolParams.arguments as Record<string, unknown>
            );
            break;
          case 'shipguard_get_blocking_graph':
            result = await handleGetBlockingGraph(
              toolParams.arguments as Record<string, unknown>
            );
            break;
          case 'shipguard_trigger_mitigation':
            result = await handleTriggerMitigation(
              toolParams.arguments as Record<string, unknown>
            );
            break;
          default:
            throw new Error(`Unknown tool: ${toolParams.name}`);
        }
        break;
      }

      default:
        throw new Error(`Unknown method: ${method}`);
    }

    return {
      statusCode: 200,
      body: JSON.stringify(successResponse(id, result)),
      headers: { 'Content-Type': ['application/json'] },
    };
  } catch (err) {
    // Generic error message — never leak stack traces, internal URLs, or env vars
    return genericInternalError(id);
  }
}
