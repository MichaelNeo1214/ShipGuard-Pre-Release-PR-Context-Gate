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
exports.getTeamworkGraphContext = getTeamworkGraphContext;
const api_1 = __importStar(require("@forge/api"));
const constants_1 = require("../config/constants");
/* ======================================================================== */
/* Status category mapping                                                  */
/* ======================================================================== */
function mapStatusCategory(categoryKey) {
    switch (categoryKey) {
        case 'done':
            return 'Done';
        case 'indeterminate':
            return 'In Progress';
        case 'new':
        default:
            return 'To Do';
    }
}
/* ======================================================================== */
/* Entity mappers                                                           */
/* ======================================================================== */
function mapJiraIssue(response) {
    return {
        key: response.key,
        id: response.id,
        summary: response.fields.summary,
        status: response.fields.status.name,
        statusCategory: mapStatusCategory(response.fields.status.statusCategory.key),
        assigneeAccountId: response.fields.assignee?.accountId,
        reporterAccountId: response.fields.reporter?.accountId,
        components: response.fields.components.map((c) => c.name),
        created: response.fields.created,
        updated: response.fields.updated,
        url: `${constants_1.SHIPGUARD_JIRA_BASE_URL}/browse/${response.key}`,
    };
}
function mapConfluencePage(response) {
    const bodyText = '';
    const adrKeywords = ['adr', 'architecture decision', 'architecture decision record'];
    const isAdr = adrKeywords.some((kw) => response.title.toLowerCase().includes(kw));
    const linkedIssueKeys = [];
    const issueKeyRegex = /[A-Z][A-Z0-9]+-\d+/g;
    let match;
    while ((match = issueKeyRegex.exec(bodyText)) !== null) {
        linkedIssueKeys.push(match[0]);
    }
    while ((match = issueKeyRegex.exec(response.title)) !== null) {
        if (!linkedIssueKeys.includes(match[0])) {
            linkedIssueKeys.push(match[0]);
        }
    }
    return {
        pageId: response.id,
        title: response.title,
        spaceKey: response.space.key,
        contentType: response.type,
        url: `${response._links.base}${response._links.webui}`,
        created: response.history.createdDate,
        lastModified: response.history.lastUpdated.when,
        isAdr,
        linkedIssueKeys,
    };
}
/* ======================================================================== */
/* Mock graph adapter                                                       */
/* ======================================================================== */
function buildMockGraphContext(issueKey) {
    const targetIssue = {
        key: issueKey,
        id: '10001',
        summary: 'Implement payment gateway migration to Stripe',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d1e',
        reporterAccountId: '5f1a2b3c4d5e6f7a8b9c0d1e',
        components: ['payments', 'checkout'],
        created: '2026-11-01T09:00:00.000Z',
        updated: '2026-11-15T14:30:00.000Z',
        url: `${constants_1.SHIPGUARD_JIRA_BASE_URL}/browse/${issueKey}`,
    };
    const blockers = [
        {
            issue: {
                key: 'PROJ-1001',
                id: '10002',
                summary: 'Upgrade Stripe SDK to latest version',
                status: 'To Do',
                statusCategory: 'To Do',
                assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d2f',
                reporterAccountId: '5f1a2b3c4d5e6f7a8b9c0d2f',
                components: ['payments'],
                created: '2026-10-20T08:00:00.000Z',
                updated: '2026-10-20T08:00:00.000Z',
                url: `${constants_1.SHIPGUARD_JIRA_BASE_URL}/browse/PROJ-1001`,
            },
            relationship: 'blocks',
            direction: 'upstream',
        },
        {
            issue: {
                key: 'PROJ-1002',
                id: '10003',
                summary: 'Update PCI compliance checklist',
                status: 'Done',
                statusCategory: 'Done',
                assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d3f',
                reporterAccountId: '5f1a2b3c4d5e6f7a8b9c0d3f',
                components: ['payments'],
                created: '2026-10-15T08:00:00.000Z',
                updated: '2026-10-25T10:00:00.000Z',
                url: `${constants_1.SHIPGUARD_JIRA_BASE_URL}/browse/PROJ-1002`,
            },
            relationship: 'isBlockedBy',
            direction: 'downstream',
        },
    ];
    const linkedConfluencePages = [
        {
            pageId: '123456789',
            title: 'ADR-001: Payment Gateway Selection Architecture Decision Record',
            spaceKey: 'ENG',
            contentType: 'page',
            url: `${constants_1.SHIPGUARD_CONFLUENCE_BASE_URL}/spaces/ENG/pages/123456789/ADR-001+Payment+Gateway+Selection`,
            created: '2026-09-01T00:00:00.000Z',
            lastModified: '2026-09-15T00:00:00.000Z',
            isAdr: true,
            linkedIssueKeys: [issueKey, 'PROJ-1001'],
        },
        {
            pageId: '123456790',
            title: 'Payment Gateway Migration Runbook',
            spaceKey: 'ENG',
            contentType: 'page',
            url: `${constants_1.SHIPGUARD_CONFLUENCE_BASE_URL}/spaces/ENG/pages/123456790/Payment+Gateway+Migration+Runbook`,
            created: '2026-10-01T00:00:00.000Z',
            lastModified: '2026-11-10T00:00:00.000Z',
            isAdr: false,
            linkedIssueKeys: [issueKey],
        },
    ];
    const contextDrift = [
        {
            page: linkedConfluencePages[0],
            ticketCreated: targetIssue.created,
            pageLastModified: linkedConfluencePages[0].lastModified,
            driftDays: 47,
            isStale: true,
        },
        {
            page: linkedConfluencePages[1],
            ticketCreated: targetIssue.created,
            pageLastModified: linkedConfluencePages[1].lastModified,
            driftDays: 5,
            isStale: false,
        },
    ];
    const recentIncidents = [
        {
            key: 'INC-4421',
            summary: 'Payment gateway latency spike affecting checkout',
            severity: 'P1',
            status: 'Resolved',
            component: 'payments',
            created: '2026-10-28T03:00:00.000Z',
            resolved: '2026-10-28T06:30:00.000Z',
            url: `${constants_1.SHIPGUARD_JIRA_BASE_URL}/browse/INC-4421`,
        },
        {
            key: 'INC-4450',
            summary: 'Intermittent Stripe webhook failures',
            severity: 'P2',
            status: 'Resolved',
            component: 'payments',
            created: '2026-11-05T11:00:00.000Z',
            resolved: '2026-11-05T14:15:00.000Z',
            url: `${constants_1.SHIPGUARD_JIRA_BASE_URL}/browse/INC-4450`,
        },
    ];
    const componentOwners = [
        {
            accountId: '5f1a2b3c4d5e6f7a8b9c0d4f',
            displayName: 'Sarah Chen',
            email: 'sarah.chen@example.com',
            components: ['payments', 'checkout'],
        },
    ];
    return {
        targetIssue,
        blockers,
        linkedConfluencePages,
        contextDrift,
        recentIncidents,
        componentOwners,
        queriedAt: new Date().toISOString(),
        source: 'mock',
    };
}
/* ======================================================================== */
/* Live graph adapter                                                       */
/* ======================================================================== */
async function buildLiveGraphContext(issueKey) {
    // Fetch the target issue
    const targetResponse = await api_1.default.asApp().requestJira((0, api_1.route) `/rest/api/3/issue/${issueKey}`);
    const targetJson = await targetResponse.json();
    const targetIssue = mapJiraIssue(targetJson);
    // Fetch linked/blocking issues via Jira search
    const jql = `issue in linkedIssues(${issueKey}) OR "Epic Link" = ${issueKey}`;
    const searchResponse = await api_1.default.asApp().requestJira((0, api_1.route) `/rest/api/3/search?jql=${encodeURIComponent(jql)}&maxResults=50`);
    const searchJson = await searchResponse.json();
    const blockers = searchJson.issues
        .filter((i) => i.key !== issueKey)
        .map((raw) => {
        const issue = mapJiraIssue({
            id: raw.id,
            key: raw.key,
            fields: {
                summary: raw.fields.summary,
                status: raw.fields.status,
                assignee: raw.fields.assignee ?? null,
                reporter: null,
                components: raw.fields.components,
                created: raw.fields.created,
                updated: raw.fields.updated,
            },
        });
        return {
            issue,
            relationship: issue.statusCategory === 'Done' ? 'isBlockedBy' : 'blocks',
            direction: issue.statusCategory === 'Done' ? 'downstream' : 'upstream',
        };
    });
    // Fetch linked Confluence pages via Confluence search
    const cql = `text ~ "${issueKey}"`;
    const confluenceResponse = await api_1.default.asApp().requestConfluence((0, api_1.route) `/rest/api/content/search?cql=${encodeURIComponent(cql)}&limit=20`);
    const confluenceJson = await confluenceResponse.json();
    const linkedConfluencePages = confluenceJson.results.map(mapConfluencePage);
    // Compute context drift
    const contextDrift = linkedConfluencePages
        .filter((page) => page.linkedIssueKeys.includes(issueKey))
        .map((page) => {
        const ticketCreated = new Date(targetIssue.created).getTime();
        const pageModified = new Date(page.lastModified).getTime();
        const driftDays = Math.floor((pageModified - ticketCreated) / (1000 * 60 * 60 * 24));
        return {
            page,
            ticketCreated: targetIssue.created,
            pageLastModified: page.lastModified,
            driftDays,
            isStale: driftDays > constants_1.STALE_ADR_AGE_DAYS && page.isAdr,
        };
    });
    // Fetch recent incidents via Teamwork Graph
    const componentList = targetIssue.components.join(',');
    const incidentResponse = await api_1.default.fetch(`${constants_1.SHIPGUARD_TEAMWORK_GRAPH_ENDPOINT}/incidents?component=${encodeURIComponent(componentList)}&severity=P1,P2&last=${constants_1.RECENT_INCIDENT_AGE_DAYS}d`, { method: 'GET' });
    const incidentJson = (await incidentResponse.json());
    const recentIncidents = incidentJson.map((inc) => ({
        key: inc.key,
        summary: inc.summary,
        severity: inc.severity,
        status: inc.status,
        component: inc.component,
        created: inc.created,
        resolved: inc.resolved,
        url: `${constants_1.SHIPGUARD_JIRA_BASE_URL}/browse/${inc.key}`,
    }));
    // Fetch component owners via Teamwork Graph
    const ownersResponse = await api_1.default.fetch(`${constants_1.SHIPGUARD_TEAMWORK_GRAPH_ENDPOINT}/owners?component=${encodeURIComponent(componentList)}`, { method: 'GET' });
    const ownersJson = (await ownersResponse.json());
    const componentOwners = ownersJson.map((o) => o);
    return {
        targetIssue,
        blockers,
        linkedConfluencePages,
        contextDrift,
        recentIncidents,
        componentOwners,
        queriedAt: new Date().toISOString(),
        source: 'live',
    };
}
/* ======================================================================== */
/* Public entry point                                                       */
/* ======================================================================== */
async function getTeamworkGraphContext(issueKey) {
    if (constants_1.SHIPGUARD_USE_MOCK_GRAPH) {
        return buildMockGraphContext(issueKey);
    }
    return buildLiveGraphContext(issueKey);
}
