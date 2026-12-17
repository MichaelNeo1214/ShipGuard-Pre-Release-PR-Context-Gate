import API, { route } from '@forge/api';
import {
  TeamworkGraphContext,
  JiraIssue,
  ConfluencePage,
  IncidentTicket,
  ComponentOwner,
  BlockingIssue,
  ContextDriftSignal,
  SanitizedText,
} from '../types/shipguard';
import {
  SHIPGUARD_USE_MOCK_GRAPH,
  SHIPGUARD_TEAMWORK_GRAPH_ENDPOINT,
  SHIPGUARD_JIRA_BASE_URL,
  SHIPGUARD_CONFLUENCE_BASE_URL,
  STALE_ADR_AGE_DAYS,
  RECENT_INCIDENT_AGE_DAYS,
} from '../config/constants';
import {
  requireValidIssueKey,
  sanitizeUntrustedText,
} from '../utils/inputValidation';

/* ======================================================================== */
/* Forge API response shapes                                                */
/* ======================================================================== */

interface JiraIssueResponse {
  id: string;
  key: string;
  fields: {
    summary: string;
    status: { name: string; statusCategory: { key: string } };
    assignee: { accountId: string; displayName: string } | null;
    reporter: { accountId: string; displayName: string } | null;
    components: Array<{ name: string }>;
    created: string;
    updated: string;
  };
}

interface JiraSearchResponse {
  issues: Array<{
    id: string;
    key: string;
    fields: {
      summary: string;
      status: { name: string; statusCategory: { key: string } };
      assignee: { accountId: string; displayName: string } | null;
      components: Array<{ name: string }>;
      created: string;
      updated: string;
    };
  }>;
}

interface ConfluencePageResponse {
  id: string;
  title: string;
  space: { key: string };
  type: 'page' | 'blogpost';
  _links: { base: string; webui: string };
  history: {
    createdDate: string;
    lastUpdated: { when: string };
  };
}

interface ConfluenceSearchResponse {
  results: ConfluencePageResponse[];
}

/* ======================================================================== */
/* Status category mapping                                                  */
/* ======================================================================== */

function mapStatusCategory(categoryKey: string): 'To Do' | 'In Progress' | 'Done' {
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
/* Entity mappers (with input sanitization)                                 */
/* ======================================================================== */

function mapJiraIssue(response: JiraIssueResponse): JiraIssue {
  return {
    key: response.key,
    id: response.id,
    summary: sanitizeUntrustedText(response.fields.summary) as unknown as string,
    status: response.fields.status.name,
    statusCategory: mapStatusCategory(response.fields.status.statusCategory.key),
    assigneeAccountId: response.fields.assignee?.accountId,
    reporterAccountId: response.fields.reporter?.accountId,
    components: response.fields.components.map((c) => sanitizeUntrustedText(c.name) as unknown as string),
    created: response.fields.created,
    updated: response.fields.updated,
    url: `${SHIPGUARD_JIRA_BASE_URL}/browse/${response.key}`,
  };
}

function mapConfluencePage(response: ConfluencePageResponse): ConfluencePage {
  const adrKeywords = ['adr', 'architecture decision', 'architecture decision record'];
  const isAdr = adrKeywords.some((kw) => response.title.toLowerCase().includes(kw));
  const linkedIssueKeys: string[] = [];
  const issueKeyRegex = /[A-Z][A-Z0-9]+-\d+/g;
  let match: RegExpExecArray | null;
  while ((match = issueKeyRegex.exec(response.title)) !== null) {
    if (!linkedIssueKeys.includes(match[0])) {
      linkedIssueKeys.push(match[0]);
    }
  }

  return {
    pageId: response.id,
    title: sanitizeUntrustedText(response.title) as unknown as string,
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

function buildMockGraphContext(issueKey: string): TeamworkGraphContext {
  const validatedKey = requireValidIssueKey(issueKey);
  const targetIssue: JiraIssue = {
    key: validatedKey,
    id: '10001',
    summary: sanitizeUntrustedText('Implement payment gateway migration to Stripe') as unknown as string,
    status: 'In Progress',
    statusCategory: 'In Progress',
    assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d1e',
    reporterAccountId: '5f1a2b3c4d5e6f7a8b9c0d1e',
    components: ['payments', 'checkout'],
    created: '2026-11-01T09:00:00.000Z',
    updated: '2026-11-15T14:30:00.000Z',
    url: `${SHIPGUARD_JIRA_BASE_URL}/browse/${validatedKey}`,
  };

  const blockers: BlockingIssue[] = [
    {
      issue: {
        key: 'PROJ-1001',
        id: '10002',
        summary: sanitizeUntrustedText('Upgrade Stripe SDK to latest version') as unknown as string,
        status: 'To Do',
        statusCategory: 'To Do',
        assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d2f',
        reporterAccountId: '5f1a2b3c4d5e6f7a8b9c0d2f',
        components: ['payments'],
        created: '2026-10-20T08:00:00.000Z',
        updated: '2026-10-20T08:00:00.000Z',
        url: `${SHIPGUARD_JIRA_BASE_URL}/browse/PROJ-1001`,
      },
      relationship: 'blocks',
      direction: 'upstream',
    },
    {
      issue: {
        key: 'PROJ-1002',
        id: '10003',
        summary: sanitizeUntrustedText('Update PCI compliance checklist') as unknown as string,
        status: 'Done',
        statusCategory: 'Done',
        assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d3f',
        reporterAccountId: '5f1a2b3c4d5e6f7a8b9c0d3f',
        components: ['payments'],
        created: '2026-10-15T08:00:00.000Z',
        updated: '2026-10-25T10:00:00.000Z',
        url: `${SHIPGUARD_JIRA_BASE_URL}/browse/PROJ-1002`,
      },
      relationship: 'isBlockedBy',
      direction: 'downstream',
    },
  ];

  const linkedConfluencePages: ConfluencePage[] = [
    {
      pageId: '123456789',
      title: sanitizeUntrustedText('ADR-001: Payment Gateway Selection Architecture Decision Record') as unknown as string,
      spaceKey: 'ENG',
      contentType: 'page',
      url: `${SHIPGUARD_CONFLUENCE_BASE_URL}/spaces/ENG/pages/123456789/ADR-001+Payment+Gateway+Selection`,
      created: '2026-09-01T00:00:00.000Z',
      lastModified: '2026-09-15T00:00:00.000Z',
      isAdr: true,
      linkedIssueKeys: [validatedKey, 'PROJ-1001'],
    },
    {
      pageId: '123456790',
      title: sanitizeUntrustedText('Payment Gateway Migration Runbook') as unknown as string,
      spaceKey: 'ENG',
      contentType: 'page',
      url: `${SHIPGUARD_CONFLUENCE_BASE_URL}/spaces/ENG/pages/123456790/Payment+Gateway+Migration+Runbook`,
      created: '2026-10-01T00:00:00.000Z',
      lastModified: '2026-11-10T00:00:00.000Z',
      isAdr: false,
      linkedIssueKeys: [validatedKey],
    },
  ];

  const contextDrift: ContextDriftSignal[] = [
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

  const recentIncidents: IncidentTicket[] = [
    {
      key: 'INC-4421',
      summary: sanitizeUntrustedText('Payment gateway latency spike affecting checkout') as unknown as string,
      severity: 'P1',
      status: 'Resolved',
      component: 'payments',
      created: '2026-10-28T03:00:00.000Z',
      resolved: '2026-10-28T06:30:00.000Z',
      url: `${SHIPGUARD_JIRA_BASE_URL}/browse/INC-4421`,
    },
    {
      key: 'INC-4450',
      summary: sanitizeUntrustedText('Intermittent Stripe webhook failures') as unknown as string,
      severity: 'P2',
      status: 'Resolved',
      component: 'payments',
      created: '2026-11-05T11:00:00.000Z',
      resolved: '2026-11-05T14:15:00.000Z',
      url: `${SHIPGUARD_JIRA_BASE_URL}/browse/INC-4450`,
    },
  ];

  const componentOwners: ComponentOwner[] = [
    {
      accountId: '5f1a2b3c4d5e6f7a8b9c0d4f',
      displayName: sanitizeUntrustedText('Sarah Chen') as unknown as string,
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

async function buildLiveGraphContext(issueKey: string): Promise<TeamworkGraphContext> {
  const validatedKey = requireValidIssueKey(issueKey);

  // Fetch the target issue
  const targetResponse = await API.asApp().requestJira(route`/rest/api/3/issue/${validatedKey}`);
  const targetJson: JiraIssueResponse = await targetResponse.json();
  const targetIssue = mapJiraIssue(targetJson);

  // Fetch linked/blocking issues via Jira search (current /rest/api/3/search/jql endpoint)
  // issueKey is validated via requireValidIssueKey above, so safe to interpolate
  const jql = `issue in linkedIssues(${validatedKey}) OR "Epic Link" = ${validatedKey}`;
  const searchResponse = await API.asApp().requestJira(
    route`/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=50`
  );
  const searchJson: JiraSearchResponse = await searchResponse.json();

  const blockers: BlockingIssue[] = searchJson.issues
    .filter((i) => i.key !== validatedKey)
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
  // issueKey is validated; CQL query uses it in a text search with proper escaping
  const cql = `text ~ "${validatedKey.replace(/"/g, '\\"')}"`;
  const confluenceResponse = await API.asApp().requestConfluence(
    route`/rest/api/content/search?cql=${encodeURIComponent(cql)}&limit=20`
  );
  const confluenceJson: ConfluenceSearchResponse = await confluenceResponse.json();
  const linkedConfluencePages: ConfluencePage[] = confluenceJson.results.map(
    mapConfluencePage
  );

  // Compute context drift
  const contextDrift: ContextDriftSignal[] = linkedConfluencePages
    .filter((page) => page.linkedIssueKeys.includes(validatedKey))
    .map((page) => {
      const ticketCreated = new Date(targetIssue.created).getTime();
      const pageModified = new Date(page.lastModified).getTime();
      const driftDays = Math.floor((pageModified - ticketCreated) / (1000 * 60 * 60 * 24));
      return {
        page,
        ticketCreated: targetIssue.created,
        pageLastModified: page.lastModified,
        driftDays,
        isStale: driftDays > STALE_ADR_AGE_DAYS && page.isAdr,
      };
    });

  // Fetch recent incidents via Teamwork Graph
  const componentList = targetIssue.components.join(',');
  const incidentResponse = await API.fetch(
    `${SHIPGUARD_TEAMWORK_GRAPH_ENDPOINT}/incidents?component=${encodeURIComponent(componentList)}&severity=P1,P2&last=${RECENT_INCIDENT_AGE_DAYS}d`,
    { method: 'GET' }
  );
  const incidentJson = (await incidentResponse.json()) as Array<{
    key: string;
    summary: string;
    severity: 'P1' | 'P2' | 'P3' | 'P4';
    status: string;
    component: string;
    created: string;
    resolved?: string;
  }>;

  const recentIncidents: IncidentTicket[] = incidentJson.map((inc) => ({
    key: inc.key,
    summary: sanitizeUntrustedText(inc.summary) as unknown as string,
    severity: inc.severity,
    status: inc.status,
    component: sanitizeUntrustedText(inc.component) as unknown as string,
    created: inc.created,
    resolved: inc.resolved,
    url: `${SHIPGUARD_JIRA_BASE_URL}/browse/${inc.key}`,
  }));

  // Fetch component owners via Teamwork Graph
  const ownersResponse = await API.fetch(
    `${SHIPGUARD_TEAMWORK_GRAPH_ENDPOINT}/owners?component=${encodeURIComponent(componentList)}`,
    { method: 'GET' }
  );
  const ownersJson = (await ownersResponse.json()) as Array<{
    accountId: string;
    displayName: string;
    email?: string;
    components: string[];
  }>;

  const componentOwners: ComponentOwner[] = ownersJson.map((o) => ({
    accountId: o.accountId,
    displayName: sanitizeUntrustedText(o.displayName) as unknown as string,
    email: o.email,
    components: o.components.map((c) => sanitizeUntrustedText(c) as unknown as string),
  }));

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

export async function getTeamworkGraphContext(
  issueKey: string
): Promise<TeamworkGraphContext> {
  if (SHIPGUARD_USE_MOCK_GRAPH) {
    return buildMockGraphContext(issueKey);
  }
  return buildLiveGraphContext(issueKey);
}
