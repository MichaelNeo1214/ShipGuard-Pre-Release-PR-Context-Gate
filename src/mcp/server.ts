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
} from '../config/constants';
import { WebTriggerRequest, WebTriggerResponse } from '@forge/api';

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
/* Bearer token verification                                                */
/* ======================================================================== */

function verifyBearerToken(
  headers: WebTriggerRequest['headers']
): boolean {
  if (!SHIPGUARD_MCP_BEARER_TOKEN) {
    return true;
  }
  const auth = headers.authorization;
  const token = Array.isArray(auth) ? auth[0] : auth;
  return token === `Bearer ${SHIPGUARD_MCP_BEARER_TOKEN}`;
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
/* Main webtrigger handler                                                  */
/* ======================================================================== */

export async function mcpHandler(
  req: WebTriggerRequest
): Promise<WebTriggerResponse> {
  if (!verifyBearerToken(req.headers)) {
    return {
      statusCode: 401,
      body: JSON.stringify({ error: 'Unauthorized' }),
      headers: { 'Content-Type': ['application/json'] },
    };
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
    const message = err instanceof Error ? err.message : 'Internal error';
    return {
      statusCode: 500,
      body: JSON.stringify(errorResponse(id, -32603, message)),
      headers: { 'Content-Type': ['application/json'] },
    };
  }
}
