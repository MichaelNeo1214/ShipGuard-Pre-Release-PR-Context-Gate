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
exports.analyzeReleaseReadiness = analyzeReleaseReadiness;
exports.postGateReportToJira = postGateReportToJira;
exports.createMitigationSubtask = createMitigationSubtask;
const api_1 = __importStar(require("@forge/api"));
const teamworkGraph_1 = require("../services/teamworkGraph");
const riskScorer_1 = require("../services/riskScorer");
function buildAdfDocument(parts) {
    return {
        type: 'doc',
        version: 1,
        content: parts.map((part) => ({
            type: 'paragraph',
            content: [{ type: 'text', text: part }],
        })),
    };
}
/* ======================================================================== */
/* analyzeReleaseReadiness                                                  */
/* ======================================================================== */
async function analyzeReleaseReadiness(input) {
    const context = await (0, teamworkGraph_1.getTeamworkGraphContext)(input.issueKey);
    const analysis = (0, riskScorer_1.scoreRisk)(context);
    return { analysis };
}
/* ======================================================================== */
/* postGateReportToJira                                                     */
/* ======================================================================== */
async function postGateReportToJira(input) {
    const context = await (0, teamworkGraph_1.getTeamworkGraphContext)(input.issueKey);
    const analysis = (0, riskScorer_1.scoreRisk)(context);
    const adfBody = buildAdfDocument([
        `## ShipGuard Release Gate Audit`,
        `**Issue:** ${analysis.issueKey}`,
        `**Ship Confidence Score:** ${analysis.score} / 100`,
        `**Risk Tier:** ${analysis.tier}`,
        `**Generated:** ${analysis.generatedAt}`,
        '',
        `### Risk Signals`,
        ...analysis.breakdown.signals.map((s) => `- ${s.reason} (${s.points} pts)`),
        analysis.breakdown.signals.length === 0
            ? `- No risk signals detected. All context checks passed.`
            : '',
        '',
        `### Mitigation Steps`,
        ...analysis.mitigations.map((m) => `- ${m.step} — ${m.citation}`),
        analysis.mitigations.length === 0
            ? `- No mitigation steps required.`
            : '',
        '',
        `### Evidence`,
        `Upstream blockers: ${analysis.evidence.blockers.length}`,
        `Stale ADRs: ${analysis.evidence.staleAdrs.length}`,
        `Recent incidents: ${analysis.evidence.incidents.length}`,
        `Component owners: ${analysis.evidence.owners.length}`,
    ]);
    const response = await api_1.default.asApp().requestJira((0, api_1.route) `/rest/api/3/issue/${input.issueKey}/comment`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ body: adfBody }),
    });
    const json = (await response.json());
    return { commentId: json.id, success: true };
}
/* ======================================================================== */
/* createMitigationSubtask                                                  */
/* ======================================================================== */
async function createMitigationSubtask(input) {
    const parentResponse = await api_1.default.asApp().requestJira((0, api_1.route) `/rest/api/3/issue/${input.parentIssueKey}?fields=id,key,project`);
    const parentJson = (await parentResponse.json());
    const fields = {
        project: { key: parentJson.project.key },
        summary: input.summary,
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
                            text: 'Auto-created by ShipGuard mitigation gate. Resolve this subtask before shipping.',
                        },
                    ],
                },
            ],
        },
    };
    if (input.ownerAccountId) {
        fields['assignee'] = { accountId: input.ownerAccountId };
    }
    const createResponse = await api_1.default.asApp().requestJira((0, api_1.route) `/rest/api/3/issue`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fields }),
    });
    const createJson = (await createResponse.json());
    return { subtaskKey: createJson.key, success: true };
}
