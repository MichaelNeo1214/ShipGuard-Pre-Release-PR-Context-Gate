"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.mcpHandler = mcpHandler;
const api_1 = __importStar(require("@forge/api"));
const teamworkGraph_1 = require("../services/teamworkGraph");
const riskScorer_1 = require("../services/riskScorer");
const constants_1 = require("../config/constants");
/* ======================================================================== */
/* JSON-RPC helpers                                                         */
/* ======================================================================== */
function successResponse(id, result) {
    return { jsonrpc: '2.0', id, result };
}
function errorResponse(id, code, message, data) {
    return {
        jsonrpc: '2.0',
        id: id,
        error: { code, message, data },
    };
}
/* ======================================================================== */
/* MCP tool definitions                                                     */
/* ======================================================================== */
const MCP_TOOLS = [
    {
        name: 'shipguard_check_pr_context',
        description: 'Evaluates release confidence for a branch/issue key before pushing.',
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
        description: 'Returns upstream blockers and stale Confluence ADRs for an issue.',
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
async function handleCheckPrContext(args) {
    const issueKey = String(args.issueKey);
    const context = await (0, teamworkGraph_1.getTeamworkGraphContext)(issueKey);
    const analysis = (0, riskScorer_1.scoreRisk)(context);
    return {
        issueKey: analysis.issueKey,
        score: analysis.score,
        tier: analysis.tier,
        safeToShip: analysis.tier === 'SAFE_TO_SHIP',
        signals: analysis.breakdown.signals,
        mitigations: analysis.mitigations,
        generatedAt: analysis.generatedAt,
    };
}
async function handleGetBlockingGraph(args) {
    const issueKey = String(args.issueKey);
    const context = await (0, teamworkGraph_1.getTeamworkGraphContext)(issueKey);
    return {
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
    };
}
async function handleTriggerMitigation(args) {
    const parentIssueKey = String(args.parentIssueKey);
    const summary = String(args.summary);
    const ownerAccountId = args.ownerAccountId
        ? String(args.ownerAccountId)
        : undefined;
    const context = await (0, teamworkGraph_1.getTeamworkGraphContext)(parentIssueKey);
    const analysis = (0, riskScorer_1.scoreRisk)(context);
    const parentResponse = await api_1.default.asApp().requestJira((0, api_1.route) `/rest/api/3/issue/${parentIssueKey}?fields=id,key,project`);
    const parentJson = (await parentResponse.json());
    const fields = {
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
    const createResponse = await api_1.default.asApp().requestJira((0, api_1.route) `/rest/api/3/issue`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fields }),
    });
    const createJson = (await createResponse.json());
    return {
        subtaskKey: createJson.key,
        success: true,
        score: analysis.score,
        tier: analysis.tier,
    };
}
/* ======================================================================== */
/* Bearer token verification                                                */
/* ======================================================================== */
function verifyBearerToken(headers) {
    if (!constants_1.SHIPGUARD_MCP_BEARER_TOKEN) {
        return true;
    }
    const auth = headers.authorization;
    const token = Array.isArray(auth) ? auth[0] : auth;
    return token === `Bearer ${constants_1.SHIPGUARD_MCP_BEARER_TOKEN}`;
}
/* ======================================================================== */
/* Parse JSON-RPC request from string body                                  */
/* ======================================================================== */
function parseJsonRpcRequest(body) {
    let parsed;
    try {
        parsed = JSON.parse(body);
    }
    catch {
        return {
            request: null,
            error: {
                statusCode: 400,
                body: JSON.stringify(errorResponse(null, -32700, 'Parse error')),
                headers: { 'Content-Type': ['application/json'] },
            },
        };
    }
    if (!parsed ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed) ||
        parsed.jsonrpc !== '2.0' ||
        typeof parsed.id === 'undefined' ||
        typeof parsed.method !== 'string') {
        return {
            request: null,
            error: {
                statusCode: 400,
                body: JSON.stringify(errorResponse(null, -32600, 'Invalid Request')),
                headers: { 'Content-Type': ['application/json'] },
            },
        };
    }
    return { request: parsed, error: null };
}
/* ======================================================================== */
/* Main webtrigger handler                                                  */
/* ======================================================================== */
async function mcpHandler(req) {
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
        let result;
        switch (method) {
            case 'initialize':
                result = {
                    protocolVersion: constants_1.MCP_PROTOCOL_VERSION,
                    capabilities: {
                        tools: {},
                    },
                    serverInfo: {
                        name: 'shipguard',
                        version: '1.0.0',
                    },
                };
                break;
            case 'tools/list':
                result = { tools: MCP_TOOLS };
                break;
            case 'tools/call': {
                const toolParams = params;
                if (!toolParams || typeof toolParams.name !== 'string') {
                    throw new Error('Invalid tools/call params');
                }
                switch (toolParams.name) {
                    case 'shipguard_check_pr_context':
                        result = await handleCheckPrContext(toolParams.arguments);
                        break;
                    case 'shipguard_get_blocking_graph':
                        result = await handleGetBlockingGraph(toolParams.arguments);
                        break;
                    case 'shipguard_trigger_mitigation':
                        result = await handleTriggerMitigation(toolParams.arguments);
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
    }
    catch (err) {
        const message = err instanceof Error ? err.message : 'Internal error';
        return {
            statusCode: 500,
            body: JSON.stringify(errorResponse(id, -32603, message)),
            headers: { 'Content-Type': ['application/json'] },
        };
    }
}
