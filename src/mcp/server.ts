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
import { logAudit } from '../utils/auditLog';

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

const ISSUE_KEY_SCHEMA = {
  type: 'string',
  description: 'Jira issue key (e.g. PROJ-101)',
  pattern: '^[A-Z][A-Z0-9]{1,9}-\\d{1,8}$',
  minLength: 4,
  maxLength: 19,
};

const MCP_TOOLS: McpTool[] = [
  {
    name: 'shipguard_check_pr_context',
    description:
      'Evaluates release confidence for a branch/issue key before pushing. Returns the score, tier, four-check gate matrix, warnings, and a deterministic PR summary.',
    inputSchema: {
      type: 'object',
      properties: {
        issueKey: ISSUE_KEY_SCHEMA,
      },
      required: ['issueKey'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Check PR Release Context',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'shipguard_get_blocking_graph',
    description:
      'Returns unresolved blocking Jira issues and stale Confluence ADRs for an issue.',
    inputSchema: {
      type: 'object',
      properties: {
        issueKey: ISSUE_KEY_SCHEMA,
      },
      required: ['issueKey'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Get Blocking Context Graph',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'shipguard_trigger_mitigation',
    description:
      'Creates a mitigation Jira subtask for an issue and assigns it to the component owner when available. Reuses an existing subtask with the same summary.',
    inputSchema: {
      type: 'object',
      properties: {
        parentIssueKey: ISSUE_KEY_SCHEMA,
        summary: {
          type: 'string',
          description: 'Mitigation subtask summary (max 255 characters)',
          minLength: 1,
          maxLength: 255,
        },
        ownerAccountId: {
          type: 'string',
          description: 'Optional Atlassian account ID for the assignee',
          pattern: '^[a-zA-Z0-9:_-]{5,128}$',
          minLength: 5,
          maxLength: 128,
        },
      },
      required: ['parentIssueKey', 'summary'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Trigger Mitigation Subtask',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

const TOOL_ALLOWED_ARGS: Record<string, readonly string[]> = {
  shipguard_check_pr_context: ['issueKey'],
  shipguard_get_blocking_graph: ['issueKey'],
  shipguard_trigger_mitigation: ['parentIssueKey', 'summary', 'ownerAccountId'],
};

/* ======================================================================== */
/* Bearer token verification (fail-closed + timing-safe)                   */
/* ======================================================================== */

/**
 * Validates MCP bearer token configuration at load time and returns a
 * fixed-length SHA-256 digest. Returns null if no usable token is configured.
 */
function getConfiguredTokenHash(): Buffer | null {
  const token = SHIPGUARD_MCP_BEARER_TOKEN;
  if (!token || token.length < MCP_MIN_BEARER_TOKEN_LENGTH) {
    return null;
  }
  // Bearer tokens must be visible ASCII without whitespace or control chars.
  if (!/^[\x21-\x7E]+$/.test(token)) {
    return null;
  }
  return crypto.createHash('sha256').update(token, 'utf8').digest();
}

const CONFIGURED_TOKEN_HASH: Buffer | null = getConfiguredTokenHash();

/**
 * Performs timing-safe comparison of the provided bearer token against the
 * configured token hash. Returns true only if tokens match exactly and a token
 * is configured. Fail-closed: missing/short/invalid configured token => false.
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
  const configuredHash = CONFIGURED_TOKEN_HASH;
  if (!configuredHash) {
    // No valid token configured — fail closed, reject all requests
    return false;
  }

  const headerToken = getAuthorizationHeader(headers);
  if (!headerToken) {
    return false;
  }

  // Strict single-space "Bearer <token>" with no trailing/extra whitespace.
  const match = /^Bearer ([^\s]+)$/.exec(headerToken);
  if (!match) {
    return false;
  }

  const providedHash = crypto
    .createHash('sha256')
    .update(match[1], 'utf8')
    .digest();
  return crypto.timingSafeEqual(providedHash, configuredHash);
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
        source: analysis.source,
        gateChecks: analysis.gateChecks,
        warnings: analysis.warnings,
        signals: analysis.breakdown.signals,
        mitigations: analysis.mitigations,
        prSummaryMarkdown: analysis.prSummaryMarkdown,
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
        warnings: context.warnings ?? [],
        unavailableChecks: context.unavailableChecks ?? [],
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
        alreadyExists: creation.alreadyExists,
        score: analysis.score,
        tier: analysis.tier,
        source: context.source,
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
  if (!Object.prototype.hasOwnProperty.call(TOOL_ALLOWED_ARGS, name)) {
    throw new McpProtocolError(-32602, 'Unknown tool');
  }
  const allowedArgs = TOOL_ALLOWED_ARGS[name];
  for (const key of Object.keys(args)) {
    if (!allowedArgs.includes(key)) {
      throw new McpProtocolError(-32602, 'Unexpected tool argument');
    }
  }

  switch (name) {
    case 'shipguard_check_pr_context':
      return handleCheckPrContext(args);
    case 'shipguard_get_blocking_graph':
      return handleGetBlockingGraph(args);
    case 'shipguard_trigger_mitigation':
      return handleTriggerMitigation(args);
    default:
      throw new McpProtocolError(-32602, 'Unknown tool');
  }
}

/* ======================================================================== */
/* Audit label helpers (never log user-controlled strings verbatim)         */
/* ======================================================================== */

function safeMethodForAudit(method: string): string {
  switch (method) {
    case 'initialize':
    case 'notifications/initialized':
    case 'tools/list':
    case 'tools/call':
      return method;
    default:
      return 'unknown_method';
  }
}

function safeToolNameForAudit(name: string): string {
  return Object.prototype.hasOwnProperty.call(TOOL_ALLOWED_ARGS, name)
    ? name
    : 'unknown_tool';
}

/* ======================================================================== */
/* Main webtrigger handler                                                  */
/* ======================================================================== */

export async function mcpHandler(
  req: WebTriggerRequest
): Promise<WebTriggerResponse> {
  // Fail-closed authentication
  if (!verifyBearerToken(req.headers)) {
    logAudit({
      surface: 'mcp',
      action: 'request',
      outcome: 'rejected',
      statusCode: 401,
      errorCategory: 'unauthorized',
    });
    return jsonHttpResponse(401, { error: 'Unauthorized' });
  }

  // Payload size limit (DoS protection)
  const sizeCheck = checkPayloadSize(req.body);
  if (sizeCheck) {
    logAudit({
      surface: 'mcp',
      action: 'request',
      outcome: 'rejected',
      statusCode: 413,
      errorCategory: 'payload_too_large',
    });
    return sizeCheck;
  }

  const { request, error } = parseJsonRpcRequest(req.body);
  if (error || !request) {
    logAudit({
      surface: 'mcp',
      action: 'request',
      outcome: 'rejected',
      statusCode: error?.statusCode ?? 400,
      errorCategory: 'invalid_json_rpc',
    });
    return (
      error ??
      jsonHttpResponse(400, errorResponse(null, -32600, 'Invalid Request'))
    );
  }

  const { id, method, params } = request;

  // JSON-RPC notifications (no id) are acknowledged with HTTP 202 and no body.
  if (id === undefined) {
    logAudit({
      surface: 'mcp',
      action: safeMethodForAudit(method),
      outcome: 'success',
      statusCode: 202,
    });
    return emptyAcceptedResponse();
  }

  const auditAction = safeMethodForAudit(method);
  const auditTool =
    method === 'tools/call' &&
    params &&
    typeof params['name'] === 'string'
      ? safeToolNameForAudit(params['name'])
      : undefined;
  const toolAuditField = auditTool ? { tool: auditTool } : {};

  try {
    let result: unknown;
    let toolExecutionFailed = false;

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
        logAudit({
          surface: 'mcp',
          action: 'notifications/initialized',
          outcome: 'success',
          statusCode: 202,
        });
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
          // Use a generic message so internal URLs, status details, or env names
          // never leak to the client.
          result = mcpErrorContentResult('Tool execution failed');
          toolExecutionFailed = true;
        }
        break;
      }

      default:
        throw new McpProtocolError(-32601, 'Method not found');
    }

    logAudit({
      surface: 'mcp',
      action: auditAction,
      ...toolAuditField,
      outcome: toolExecutionFailed ? 'failure' : 'success',
      statusCode: 200,
      ...(toolExecutionFailed
        ? { errorCategory: 'tool_execution_failed' }
        : {}),
    });
    return jsonHttpResponse(200, successResponse(id, result));
  } catch (err) {
    if (err instanceof McpProtocolError) {
      logAudit({
        surface: 'mcp',
        action: auditAction,
        ...toolAuditField,
        outcome: 'failure',
        statusCode: 200,
        errorCategory:
          err.code === -32601
            ? 'method_not_found'
            : err.code === -32602
              ? 'invalid_params'
              : 'protocol_error',
      });
      return jsonHttpResponse(200, errorResponse(id, err.code, err.message));
    }
    logAudit({
      surface: 'mcp',
      action: auditAction,
      ...toolAuditField,
      outcome: 'failure',
      statusCode: 500,
      errorCategory: 'internal_error',
    });
    // Generic internal error — never leak stack traces, internal URLs, or env vars
    return jsonHttpResponse(500, errorResponse(id, -32603, 'Internal error'));
  }
}
