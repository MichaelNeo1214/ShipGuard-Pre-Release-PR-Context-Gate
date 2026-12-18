import API, { route } from '@forge/api';
import {
  TeamworkGraphContext,
  JiraIssue,
  ConfluencePage,
  IncidentTicket,
  ComponentOwner,
  BlockingIssue,
  ContextDriftSignal,
} from '../types/shipguard';
import {
  SHIPGUARD_USE_MOCK_GRAPH,
  SHIPGUARD_JIRA_BASE_URL,
  SHIPGUARD_CONFLUENCE_BASE_URL,
  STALE_ADR_AGE_DAYS,
  RECENT_INCIDENT_AGE_DAYS,
} from '../config/constants';
import { assertIssueKey, untrustedText } from '../security/validation';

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
    components: Array<{ id?: string; name: string }>;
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
      components: Array<{ id?: string; name: string }>;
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

interface JiraIncidentSearchResponse {
  issues: Array<{
    key: string;
    fields: {
      summary: string;
      status: { name: string };
      priority: { name: string } | null;
      labels: string[];
      components: Array<{ name: string }>;
      created: string;
      resolutiondate: string | null;
    };
  }>;
}

interface JiraComponentResponse {
  id: string;
  name: string;
  lead?: {
    accountId: string;
    displayName: string;
    emailAddress?: string;
  } | null;
}

function quoteJqlString(value: string): string {
  const escaped = value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
  return `"${escaped}"`;
}

function mapIncidentSeverity(
  labels: string[],
  priorityName?: string
): IncidentTicket['severity'] {
  for (const label of labels) {
    const match = /^(?:(?:severity-|sev-?)p?|p)([1-4])$/i.exec(label.trim());
    if (match) {
      return `P${match[1]}` as IncidentTicket['severity'];
    }
  }
  switch (priorityName?.trim().toLowerCase()) {
    case 'highest':
    case 'critical':
    case 'blocker':
    case 'p1':
      return 'P1';
    case 'high':
    case 'major':
    case 'p2':
      return 'P2';
    case 'medium':
    case 'normal':
    case 'p3':
      return 'P3';
    default:
      return 'P4';
  }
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
    summary: untrustedText(response.fields.summary),
    status: response.fields.status.name,
    statusCategory: mapStatusCategory(response.fields.status.statusCategory.key),
    assigneeAccountId: response.fields.assignee?.accountId,
    reporterAccountId: response.fields.reporter?.accountId,
    components: response.fields.components.map((c) => c.name),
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
    title: untrustedText(response.title),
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
  const targetIssue: JiraIssue = {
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
    url: `${SHIPGUARD_JIRA_BASE_URL}/browse/${issueKey}`,
  };

  const blockers: BlockingIssue[] = [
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
        url: `${SHIPGUARD_JIRA_BASE_URL}/browse/PROJ-1001`,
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
        url: `${SHIPGUARD_JIRA_BASE_URL}/browse/PROJ-1002`,
      },
      relationship: 'isBlockedBy',
      direction: 'downstream',
    },
  ];

  const linkedConfluencePages: ConfluencePage[] = [
    {
      pageId: '123456789',
      title: 'ADR-001: Payment Gateway Selection Architecture Decision Record',
      spaceKey: 'ENG',
      contentType: 'page',
      url: `${SHIPGUARD_CONFLUENCE_BASE_URL}/spaces/ENG/pages/123456789/ADR-001+Payment+Gateway+Selection`,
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
      url: `${SHIPGUARD_CONFLUENCE_BASE_URL}/spaces/ENG/pages/123456790/Payment+Gateway+Migration+Runbook`,
      created: '2026-10-01T00:00:00.000Z',
      lastModified: '2026-11-10T00:00:00.000Z',
      isAdr: false,
      linkedIssueKeys: [issueKey],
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
      summary: 'Payment gateway latency spike affecting checkout',
      severity: 'P1',
      status: 'Resolved',
      component: 'payments',
      created: '2026-10-28T03:00:00.000Z',
      resolved: '2026-10-28T06:30:00.000Z',
      url: `${SHIPGUARD_JIRA_BASE_URL}/browse/INC-4421`,
    },
    {
      key: 'INC-4450',
      summary: 'Intermittent Stripe webhook failures',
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

async function buildLiveGraphContext(issueKey: string): Promise<TeamworkGraphContext> {
  // Fetch the target issue
  const targetResponse = await API.asApp().requestJira(route`/rest/api/3/issue/${issueKey}`);
  if (!targetResponse.ok) {
    throw new Error(`Failed to fetch Jira issue ${issueKey} (HTTP ${targetResponse.status})`);
  }
  const targetJson: JiraIssueResponse = await targetResponse.json();
  const targetIssue = mapJiraIssue(targetJson);

  // issueKey was validated against ISSUE_KEY_REGEX in getTeamworkGraphContext,
  // so it cannot break out of the JQL/CQL below. Quote it anyway as defence in depth.
  // Fetch linked/blocking issues via Jira search (current /rest/api/3/search/jql endpoint)
  const jql = `issue in linkedIssues("${issueKey}") OR parent = "${issueKey}"`;
  const searchResponse = await API.asApp().requestJira(
    route`/rest/api/3/search/jql?jql=${jql}&maxResults=50&fields=summary,status,assignee,components,created,updated`
  );
  if (!searchResponse.ok) {
    throw new Error(`Failed to search linked Jira issues for ${issueKey} (HTTP ${searchResponse.status})`);
  }
  const searchJson: JiraSearchResponse = await searchResponse.json();

  const blockers: BlockingIssue[] = searchJson.issues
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
  const confluenceResponse = await API.asApp().requestConfluence(
    route`/rest/api/content/search?cql=${cql}&limit=20&expand=space,history,history.lastUpdated`
  );
  if (!confluenceResponse.ok) {
    throw new Error(`Failed to search Confluence pages for ${issueKey} (HTTP ${confluenceResponse.status})`);
  }
  const confluenceJson: ConfluenceSearchResponse = await confluenceResponse.json();
  const linkedConfluencePages: ConfluencePage[] = confluenceJson.results.map(
    mapConfluencePage
  );

  // Compute context drift
  const contextDrift: ContextDriftSignal[] = linkedConfluencePages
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
        isStale: driftDays > STALE_ADR_AGE_DAYS && page.isAdr,
      };
    });

  // Fetch recent incidents via Jira JQL search for matching components
  let recentIncidents: IncidentTicket[] = [];
  if (targetIssue.components.length > 0) {
    const targetComponentSet = new Set(targetIssue.components);
    const quotedComponents = targetIssue.components.map(quoteJqlString).join(', ');
    const incidentJql =
      `issuetype = "Incident" AND component in (${quotedComponents}) ` +
      `AND created >= -${RECENT_INCIDENT_AGE_DAYS}d AND key != "${issueKey}" ` +
      `ORDER BY created DESC`;
    const incidentResponse = await API.asApp().requestJira(
      route`/rest/api/3/search/jql?jql=${incidentJql}&maxResults=50&fields=summary,status,priority,labels,components,created,resolutiondate`
    );
    if (!incidentResponse.ok) {
      throw new Error(`Failed to search recent incidents for ${issueKey} (HTTP ${incidentResponse.status})`);
    }
    const incidentJson = (await incidentResponse.json()) as JiraIncidentSearchResponse;
    recentIncidents = incidentJson.issues.map((inc) => ({
      key: inc.key,
      summary: untrustedText(inc.fields.summary),
      severity: mapIncidentSeverity(inc.fields.labels ?? [], inc.fields.priority?.name),
      status: inc.fields.status.name,
      component:
        (inc.fields.components ?? []).find((c) => targetComponentSet.has(c.name))?.name ??
        targetIssue.components[0],
      created: inc.fields.created,
      resolved: inc.fields.resolutiondate ?? undefined,
      url: `${SHIPGUARD_JIRA_BASE_URL}/browse/${inc.key}`,
    }));
  }

  // Fetch component leads via Jira component API
  const uniqueComponents = new Map<string, string>();
  for (const component of targetJson.fields.components) {
    if (component.id && !uniqueComponents.has(component.id)) {
      uniqueComponents.set(component.id, component.name);
    }
  }
  const ownerMap = new Map<string, ComponentOwner>();
  const componentEntries = await Promise.all(
    Array.from(uniqueComponents.entries()).map(async ([componentId, fallbackName]) => {
      const componentResponse = await API.asApp().requestJira(
        route`/rest/api/3/component/${componentId}`
      );
      if (!componentResponse.ok) {
        throw new Error(
          `Failed to fetch Jira component ${componentId} for ${issueKey} (HTTP ${componentResponse.status})`
        );
      }
      const componentJson = (await componentResponse.json()) as JiraComponentResponse;
      return { componentJson, fallbackName };
    })
  );
  for (const { componentJson, fallbackName } of componentEntries) {
    const lead = componentJson.lead;
    if (!lead?.accountId) {
      continue;
    }
    const componentName = componentJson.name || fallbackName;
    const existing = ownerMap.get(lead.accountId);
    if (existing) {
      if (!existing.components.includes(componentName)) {
        existing.components.push(componentName);
      }
    } else {
      ownerMap.set(lead.accountId, {
        accountId: lead.accountId,
        displayName: untrustedText(lead.displayName),
        email: lead.emailAddress,
        components: [componentName],
      });
    }
  }
  const componentOwners: ComponentOwner[] = Array.from(ownerMap.values());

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
  rawIssueKey: string
): Promise<TeamworkGraphContext> {
  const issueKey = assertIssueKey(rawIssueKey);
  if (SHIPGUARD_USE_MOCK_GRAPH) {
    return buildMockGraphContext(issueKey);
  }
  return buildLiveGraphContext(issueKey);
}
