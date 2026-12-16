"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.uiResolver = exports.resolver = void 0;
const resolver_1 = __importDefault(require("@forge/resolver"));
const teamworkGraph_1 = require("../services/teamworkGraph");
const riskScorer_1 = require("../services/riskScorer");
const actions_1 = require("../rovo/actions");
const resolver = new resolver_1.default();
exports.resolver = resolver;
/**
 * getGateAnalysis — bind to Forge UI Kit panel for Member 2.
 * Returns the full GateAnalysisResult for display in the UI.
 */
resolver.define('getGateAnalysis', async (request) => {
    const input = request.payload;
    const context = await (0, teamworkGraph_1.getTeamworkGraphContext)(input.issueKey);
    const analysis = (0, riskScorer_1.scoreRisk)(context);
    return { analysis };
});
/**
 * executeMitigation — bind to Forge UI Kit action button for Member 2.
 * Creates a mitigation subtask via the Rovo action handler.
 */
resolver.define('executeMitigation', async (request) => {
    const input = request.payload;
    const result = await (0, actions_1.createMitigationSubtask)({
        parentIssueKey: input.parentIssueKey,
        summary: input.analysis.mitigations[0]?.step ??
            `Mitigate risks for ${input.parentIssueKey}`,
        ownerAccountId: input.ownerAccountId,
    });
    return { subtaskKey: result.subtaskKey, success: result.success };
});
/**
 * getMcpConfigSnippet — returns a copy-paste MCP client config snippet
 * plus the webtrigger endpoint URL for Member 2's UI Kit MCP config panel.
 */
resolver.define('getMcpConfigSnippet', async () => {
    const endpointUrl = 'https://api.atlassian.com/mcp';
    const snippet = JSON.stringify({
        servers: {
            shipguard: {
                command: 'npx',
                args: ['mcp-remote-client', endpointUrl],
                env: {
                    SHIPGUARD_MCP_ENDPOINT: endpointUrl,
                    SHIPGUARD_MCP_BEARER_TOKEN: '${SHIPGUARD_MCP_BEARER_TOKEN}',
                },
            },
        },
    }, null, 2);
    return { snippet, endpointUrl };
});
exports.uiResolver = resolver.getDefinitions();
