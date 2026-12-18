import { WebTriggerRequest, WebTriggerResponse } from '@forge/api';
import crypto from 'crypto';
import { getTeamworkGraphContext } from '../services/teamworkGraph';
import { scoreRisk } from '../services/riskScorer';
import {
  JsonRpcErrorResponse,
  JsonRpcId,
  JsonRpcRequest,
  JsonRpcSuccessResponse,
  McpTool,
} from '../types/shipguard';
import {
  SHIPGUARD_MCP_BEARER_TOKEN,
  MCP_PROTOCOL_VERSION,
  MCP_MIN_BEARER_TOKEN_LENGTH,
  MCP_MAX_REQUEST_BODY_BYTES,
} from '../config/constants';
import {
  requireValidIssueKey,
  sanitizeObject,
  validateAccountId,
  validateSummary,
} from '../utils/inputValidation';
import { createMitigationSubtask } from '../rovo/actions';

/* ======================================================================== */
/* JSON-RPC helpers                                                         */
/* ======================================================================== */

class McpProtocolError extends Error {
  readonly code: number;

  constructor(code: number, message: string) {
    super(message);
    this.name = 'McpProtocolError';
    this.code = code;
  }
}

function successResponse(
  id: JsonRpcId,
  result: unknown
): JsonRpcSuccessResponse {
  return { jsonrpc: '2.0', id, result };
}

function errorResponse(
  id: JsonRpcId | null,
  code: number,
  message: string,
  data?: unknown
): JsonRpcErrorResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}

function jsonHttpResponse(
  statusCode: number,
  payload: unknown
): WebTriggerResponse {
  return {
    statusCode,
    body: JSON.stringify(payload),
    headers: { 'Content-Type': ['application/json'] },
  };
}

function emptyAcceptedResponse(): WebTriggerResponse {
  return {
    statusCode: 202,
    body: '',
    headers: { 'Content-Type': ['application/json'] },
  };
}

function mcpContentResult(text: string): unknown {
  return {
    content: [{ type: 'text', text }],
    isError: false,
  };
}

function mcpErrorContentResult(text: string): unknown {
  return {
    content: [{ type: 'text', text }],
    isError: true,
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
          description: 'Jira issue key (e.g. PROJ-101)',
        },
      },
      required: ['issueKey'],
      additionalProperties: false,
    },
  },
  {
    name: 'shipguard_get_blocking_graph',
    description:
      'Returns unresolved blocking Jira issues and stale Confluence ADRs for an issue.',
    inputSchema: {
      type: 'object',
      properties: {
        issueKey: {
          type: 'string',
          description: 'Jira issue key (e.g. PROJ-101)',
        },
      },
      required: ['issueKey'],
      additionalProperties: false,
    },
  },
  {
    name: 'shipguard_trigger_mitigation',
    description:
      'Creates a mitigation Jira subtask assigned to the component owner directly from the developer IDE.',
    inputSchema: {
      type: 'object',
      properties: {
        parentIssueKey: {
          type: 'string',
          description: 'Parent Jira issue key (e.g. PROJ-101)',
        },
        summary: {
          type: 'string',
          description: 'Mitigation subtask summary (max 255 characters)',
        },
        ownerAccountId: {
          type: 'string',
          description: 'Optional Atlassian account ID for the assignee',
        },
      },
      required: ['parentIssueKey', 'summary'],
      additionalProperties: false,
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
function getAuthorizationHeader(
  headers: WebTriggerRequest['headers']
): string | undefined {
  for (const [key, value] of Object.entries(headers ?? {})) {
    if (key.toLowerCase() !== 'authorization') {
      continue;
    }
    if (Array.isArray(value)) {
      return typeof value[0] === 'string' ? value[0] : undefined;
    }
    return typeof value === 'string' ? value : undefined;
  }
  return undefined;
}

function verifyBearerToken(headers: WebTriggerRequest['headers']): boolean {
  const configured = CONFIGURED_TOKEN;
  if (!configured) {
    // No valid token configured — fail closed, reject all requests
    return false;
  }

  const headerToken = getAuthorizationHeader(headers);
  if (!headerToken) {
    return false;
  }

  const bearerPrefix = 'Bearer ';
  if (!headerToken.startsWith(bearerPrefix)) {
    return false;
  }

  const provided = Buffer.from(headerToken.slice(bearerPrefix.length), 'utf8');
  if (provided.length !== configured.length) {
    return false;
  }

  return crypto.timingSafeEqual(provided, configured);
}

/* ======================================================================== */
/* Payload size limit                                                       */
/* ======================================================================== */

function checkPayloadSize(body: unknown): WebTriggerResponse | null {
  if (typeof body !== 'string') {
    return jsonHttpResponse(
      400,
      errorResponse(null, -32700, 'Request body must be a JSON string')
    );
  }
  const size = Buffer.byteLength(body, 'utf8');
  if (size > MCP_MAX_REQUEST_BODY_BYTES) {
    return jsonHttpResponse(
      413,
      errorResponse(null, -32600, 'Request entity too large')
    );
  }
  return null;
}

/* ======================================================================== */
/* Parse JSON-RPC request from string body                                  */
/* ======================================================================== */

function parseJsonRpcRequest(body: string): {
  request: JsonRpcRequest | null;
  error: WebTriggerResponse | null;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return {
      request: null,
      error: jsonHttpResponse(
        400,
        errorResponse(null, -32700, 'Parse error')
      ),
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      request: null,
      error: jsonHttpResponse(
        400,
        errorResponse(null, -32600, 'Invalid Request')
      ),
    };
  }

  // Prototype pollution guard: sanitize before use
  const sanitized = sanitizeObject(parsed as Record<string, unknown>);
  const jsonrpc = sanitized['jsonrpc'];
  const method = sanitized['method'];
  const rawId = sanitized['id'];
  const rawParams = sanitized['params'];

  const idIsValid =
    rawId === undefined ||
    typeof rawId === 'string' ||
    typeof rawId === 'number';
  const paramsAreValid =
    rawParams === undefined ||
    (rawParams !== null &&
      typeof rawParams === 'object' &&
      !Array.isArray(rawParams));

  if (
    jsonrpc !== '2.0' ||
    typeof method !== 'string' ||
    method.length === 0 ||
    !idIsValid ||
    !paramsAreValid
  ) {
    return {
      request: null,
      error: jsonHttpResponse(
        400,
        errorResponse(
          typeof rawId === 'string' || typeof rawId === 'number' ? rawId : null,
          -32600,
          'Invalid Request'
        )
      ),
    };
  }

  const request: JsonRpcRequest = {
    jsonrpc: '2.0',
    method,
  };
  if (typeof rawId === 'string' || typeof rawId === 'number') {
    request.id = rawId;
  }
  if (rawParams !== undefined) {
    request.params = rawParams as Record<string, unknown>;
  }

  return { request, error: null };
}

/* ======================================================================== */
/* Tool handlers                                                            */
/* ======================================================================== */

function requireIssueKeyArg(
  args: Record<string, unknown>,
  fieldName: string
): string {
  try {
    return requireValidIssueKey(args[fieldName]);
  } catch (err) {
    throw new McpProtocolError(
      -32602,
      `${fieldName}: ${err instanceof Error ? err.message : 'invalid issue key'}`
    );
  }
}

async function handleCheckPrContext(
  args: Record<string, unknown>
): Promise<unknown> {
  const issueKey = requireIssueKeyArg(args, 'issueKey');
  const context = await getTeamworkGraphContext(issueKey);
  const analysis = scoreRisk(context);
  return mcpContentResult(
    JSON.stringify(
      {
        issueKey: analysis.issueKey,
        score: analysis.score,
        tier: analysis.tier,
        safeToShip: analysis.tier === 'SAFE_TO_SHIP',
        source: context.source,
        signals: analysis.breakdown.signals,
        mitigations: analysis.mitigations,
        generatedAt: analysis.generatedAt,
      },
      null,
      2
    )
  );
}

async function handleGetBlockingGraph(
  args: Record<string, unknown>
): Promise<unknown> {
  const issueKey = requireIssueKeyArg(args, 'issueKey');
  const context = await getTeamworkGraphContext(issueKey);
  return mcpContentResult(
    JSON.stringify(
      {
        issueKey,
        source: context.source,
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

async function handleTriggerMitigation(
  args: Record<string, unknown>
): Promise<unknown> {
  const parentIssueKey = requireIssueKeyArg(args, 'parentIssueKey');

  const summaryResult = validateSummary(args.summary);
  if (!summaryResult.valid || !summaryResult.value) {
    throw new McpProtocolError(
      -32602,
      `summary: ${summaryResult.error ?? 'invalid summary'}`
    );
  }

  let ownerAccountId: string | undefined;
  if (
    args.ownerAccountId !== undefined &&
    args.ownerAccountId !== null &&
    args.ownerAccountId !== ''
  ) {
    const ownerResult = validateAccountId(args.ownerAccountId);
    if (!ownerResult.valid || !ownerResult.value) {
      throw new McpProtocolError(
        -32602,
        `ownerAccountId: ${ownerResult.error ?? 'invalid account ID'}`
      );
    }
    ownerAccountId = ownerResult.value;
  }

  const context = await getTeamworkGraphContext(parentIssueKey);
  const analysis = scoreRisk(context);
  const creation = await createMitigationSubtask({
    parentIssueKey,
    summary: summaryResult.value,
    ownerAccountId,
  });

  return mcpContentResult(
    JSON.stringify(
      {
        issueKey: parentIssueKey,
        subtaskKey: creation.subtaskKey,
        success: creation.success,
        score: analysis.score,
        tier: analysis.tier,
      },
      null,
      2
    )
  );
}

async function dispatchTool(
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  switch (name) {
    case 'shipguard_check_pr_context':
      return handleCheckPrContext(args);
    case 'shipguard_get_blocking_graph':
      return handleGetBlockingGraph(args);
    case 'shipguard_trigger_mitigation':
      return handleTriggerMitigation(args);
    default:
      throw new McpProtocolError(-32602, `Unknown tool: ${name}`);
  }
}

/* ======================================================================== */
/* Main webtrigger handler                                                  */
/* ======================================================================== */

export async function mcpHandler(
  req: WebTriggerRequest
): Promise<WebTriggerResponse> {
  // Fail-closed authentication
  if (!verifyBearerToken(req.headers)) {
    return jsonHttpResponse(401, { error: 'Unauthorized' });
  }

  // Payload size limit (DoS protection)
  const sizeCheck = checkPayloadSize(req.body);
  if (sizeCheck) {
    return sizeCheck;
  }

  const { request, error } = parseJsonRpcRequest(req.body);
  if (error || !request) {
    return (
      error ??
      jsonHttpResponse(400, errorResponse(null, -32600, 'Invalid Request'))
    );
  }

  const { id, method, params } = request;

  // JSON-RPC notifications (no id) are acknowledged with HTTP 202 and no body.
  if (id === undefined) {
    return emptyAcceptedResponse();
  }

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
        return emptyAcceptedResponse();

      case 'tools/list':
        result = { tools: MCP_TOOLS };
        break;

      case 'tools/call': {
        if (!params || typeof params['name'] !== 'string') {
          throw new McpProtocolError(
            -32602,
            'tools/call requires a string tool name'
          );
        }
        const toolName = params['name'];
        const rawArgs = params['arguments'] ?? {};
        if (
          rawArgs === null ||
          typeof rawArgs !== 'object' ||
          Array.isArray(rawArgs)
        ) {
          throw new McpProtocolError(
            -32602,
            'tools/call arguments must be an object'
          );
        }
        try {
          result = await dispatchTool(
            toolName,
            rawArgs as Record<string, unknown>
          );
        } catch (err) {
          if (err instanceof McpProtocolError) {
            throw err;
          }
          // Return tool execution failures as MCP tool results with isError=true.
          result = mcpErrorContentResult(
            err instanceof Error ? err.message : 'Tool execution failed'
          );
        }
        break;
      }

      default:
        throw new McpProtocolError(-32601, `Method not found: ${method}`);
    }

    return jsonHttpResponse(200, successResponse(id, result));
  } catch (err) {
    if (err instanceof McpProtocolError) {
      return jsonHttpResponse(200, errorResponse(id, err.code, err.message));
    }
    // Generic internal error — never leak stack traces, internal URLs, or env vars
    return jsonHttpResponse(500, errorResponse(id, -32603, 'Internal error'));
  }
}
