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
  SHIPGUARD_JIRA_BASE_URL,
  SHIPGUARD_CONFLUENCE_BASE_URL,
  STALE_ADR_AGE_DAYS,
  RECENT_INCIDENT_AGE_DAYS,
  UPSTREAM_REQUEST_TIMEOUT_MS,
} from '../config/constants';
import {
  requireValidIssueKey,
  requireValidProjectKey,
  sanitizeUntrustedText,
  validateAccountId,
  normalizeHttpsBaseUrl,
  toSafeHttpsUrl,
} from '../utils/inputValidation';

const DAY_MS = 24 * 60 * 60 * 1000;

/* ======================================================================== */
/* Forge API response shapes                                                */
/* ======================================================================== */

interface JiraStatusResponse {
  name: string;
  statusCategory: { key: string };
}

interface JiraUserResponse {
  accountId: string;
  displayName: string;
}

interface JiraLinkedIssueResponse {
  id: string;
  key: string;
  fields: {
    summary: string;
    status: JiraStatusResponse;
    assignee?: JiraUserResponse | null;
    components?: Array<{ name: string }>;
    created?: string;
    updated?: string;
  };
}

interface JiraIssueLinkResponse {
  type: {
    name: string;
    inward: string;
    outward: string;
  };
  inwardIssue?: JiraLinkedIssueResponse;
  outwardIssue?: JiraLinkedIssueResponse;
}

interface JiraIssueResponse {
  id: string;
  key: string;
  fields: {
    summary: string;
    status: JiraStatusResponse;
    assignee?: JiraUserResponse | null;
    components?: Array<{ name: string }>;
    created?: string;
    updated?: string;
    project?: { key: string; id?: string };
    issuelinks?: JiraIssueLinkResponse[];
    labels?: string[];
  };
}

interface JiraSearchResponse {
  issues: Array<{
    id: string;
    key: string;
    fields: {
      summary: string;
      status: JiraStatusResponse;
      labels?: string[];
      created?: string;
      components?: Array<{ name: string }>;
    };
  }>;
}

interface JiraComponentResponse {
  id?: string;
  name: string;
  leadAccountId?: string;
  lead?: JiraUserResponse;
}

interface ConfluencePageResponse {
  id: string;
  title: string;
  space: { key: string };
  type: 'page' | 'blogpost';
  _links: { base?: string; webui?: string };
  history: {
    createdDate: string;
    lastUpdated: { when: string };
  };
}

interface ConfluenceSearchResponse {
  results: ConfluencePageResponse[];
}

/* ======================================================================== */
/* URL helpers                                                              */
/* ======================================================================== */

function jiraIssueUrl(issueKey: string): string {
  const base = normalizeHttpsBaseUrl(SHIPGUARD_JIRA_BASE_URL);
  if (!base) {
    return '';
  }
  return `${base}/browse/${encodeURIComponent(issueKey)}`;
}

function confluencePageUrl(spaceKey: string, pageId: string): string {
  const base = normalizeHttpsBaseUrl(SHIPGUARD_CONFLUENCE_BASE_URL);
  if (!base) {
    return '';
  }
  const wikiRoot = base.endsWith('/wiki') ? base : `${base}/wiki`;
  return `${wikiRoot}/spaces/${encodeURIComponent(spaceKey)}/pages/${encodeURIComponent(pageId)}`;
}

function escapeQueryLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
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

function mapJiraIssue(
  response: JiraIssueResponse,
  fallbackCreated: string,
  fallbackUpdated: string
): JiraIssue {
  const assigneeId = response.fields.assignee?.accountId;
  const validAssignee = assigneeId ? validateAccountId(assigneeId) : null;

  return {
    key: response.key,
    id: response.id,
    summary: sanitizeUntrustedText(response.fields.summary) as SanitizedText,
    status: sanitizeUntrustedText(response.fields.status.name) as SanitizedText,
    statusCategory: mapStatusCategory(response.fields.status.statusCategory.key),
    assigneeAccountId:
      validAssignee?.valid && validAssignee.value ? validAssignee.value : undefined,
    components: (response.fields.components ?? []).map(
      (c) => sanitizeUntrustedText(c.name) as SanitizedText
    ),
    created: response.fields.created ?? fallbackCreated,
    updated: response.fields.updated ?? fallbackUpdated,
    url: jiraIssueUrl(response.key),
  };
}

function mapConfluencePage(
  response: ConfluencePageResponse,
  matchedIssueKey?: string
): ConfluencePage {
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
  if (matchedIssueKey && !linkedIssueKeys.includes(matchedIssueKey)) {
    // The CQL search matched this page on issueKey, even if the key is only in the body.
    linkedIssueKeys.push(matchedIssueKey);
  }

  const spaceKey = sanitizeUntrustedText(response.space.key) as SanitizedText;
  const rawBase = response._links?.base ?? '';
  const webui = response._links?.webui ?? '';
  let url = '';
  if (
    typeof rawBase === 'string' &&
    typeof webui === 'string' &&
    webui.startsWith('/') &&
    !webui.startsWith('//')
  ) {
    const base = normalizeHttpsBaseUrl(rawBase);
    if (base) {
      url = toSafeHttpsUrl(`${base}${webui}`);
    }
  }
  if (!url) {
    url = confluencePageUrl(spaceKey, response.id);
  }

  return {
    pageId: response.id,
    title: sanitizeUntrustedText(response.title) as SanitizedText,
    spaceKey,
    contentType: response.type === 'blogpost' ? 'blogpost' : 'page',
    url,
    created: response.history.createdDate,
    lastModified: response.history.lastUpdated.when,
    isAdr,
    linkedIssueKeys,
  };
}

function computeDrift(
  page: ConfluencePage,
  ticketCreated: string
): ContextDriftSignal {
  const ticketCreatedMs = Date.parse(ticketCreated);
  const pageModifiedMs = Date.parse(page.lastModified);
  const rawDays =
    Number.isFinite(ticketCreatedMs) && Number.isFinite(pageModifiedMs)
      ? Math.floor((ticketCreatedMs - pageModifiedMs) / DAY_MS)
      : 0;
  const driftDays = Math.max(0, rawDays);
  return {
    page,
    ticketCreated,
    pageLastModified: page.lastModified,
    driftDays,
    isStale: page.isAdr && driftDays > STALE_ADR_AGE_DAYS,
  };
}

/* ======================================================================== */
/* Mock graph adapter (deterministic, aligned with scripts/seed-demo.mjs)   */
/* ======================================================================== */

function buildMockGraphContext(issueKey: string): TeamworkGraphContext {
  const validatedKey = requireValidIssueKey(issueKey);
  const targetCreated = '2026-11-01T09:00:00.000Z';
  const targetIssue: JiraIssue = {
    key: validatedKey,
    id: '10001',
    summary: sanitizeUntrustedText(
      'Ship Checkout Service v2.4 to Production'
    ) as SanitizedText,
    status: 'In Progress',
    statusCategory: 'In Progress',
    assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d4f',
    components: ['checkout-core'],
    created: targetCreated,
    updated: '2026-11-15T14:30:00.000Z',
    url: jiraIssueUrl(validatedKey),
  };

  const blockers: BlockingIssue[] = [
    {
      issue: {
        key: 'PROJ-100',
        id: '10002',
        summary: sanitizeUntrustedText(
          'Migrate Auth Token Signing Key'
        ) as SanitizedText,
        status: 'In Progress',
        statusCategory: 'In Progress',
        assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d2f',
        components: ['checkout-core'],
        created: '2026-10-20T08:00:00.000Z',
        updated: '2026-10-25T10:00:00.000Z',
        url: jiraIssueUrl('PROJ-100'),
      },
      relationship: 'blocks',
      direction: 'upstream',
    },
  ];

  const linkedConfluencePages: ConfluencePage[] = [
    {
      pageId: '123456789',
      title: sanitizeUntrustedText(
        'ADR-014: Checkout Service Tokenization'
      ) as SanitizedText,
      spaceKey: 'ARCH',
      contentType: 'page',
      url: confluencePageUrl('ARCH', '123456789'),
      created: '2026-09-01T00:00:00.000Z',
      lastModified: '2026-09-15T00:00:00.000Z',
      isAdr: true,
      linkedIssueKeys: [validatedKey, 'PROJ-100'],
    },
    {
      pageId: '123456790',
      title: sanitizeUntrustedText(
        'Checkout Service Migration Runbook'
      ) as SanitizedText,
      spaceKey: 'ARCH',
      contentType: 'page',
      url: confluencePageUrl('ARCH', '123456790'),
      created: '2026-10-01T00:00:00.000Z',
      lastModified: '2026-11-10T00:00:00.000Z',
      isAdr: false,
      linkedIssueKeys: [validatedKey],
    },
  ];

  const contextDrift: ContextDriftSignal[] = linkedConfluencePages.map((page) =>
    computeDrift(page, targetCreated)
  );

  const recentIncidents: IncidentTicket[] = [
    {
      key: 'PROJ-99',
      summary: sanitizeUntrustedText(
        'P1 Checkout Latency & Timeout Incident'
      ) as SanitizedText,
      severity: 'P1',
      status: 'Open',
      component: 'checkout-core',
      created: '2026-11-10T08:00:00.000Z',
      url: jiraIssueUrl('PROJ-99'),
    },
  ];

  const componentOwners: ComponentOwner[] = [
    {
      accountId: '5f1a2b3c4d5e6f7a8b9c0d4f',
      displayName: sanitizeUntrustedText('Sarah Chen') as SanitizedText,
      components: ['checkout-core'],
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
/* Live adapter (Jira + Confluence REST context)                            */
/* ======================================================================== */

function mapBlockers(
  links: JiraIssueLinkResponse[],
  targetIssue: JiraIssue
): BlockingIssue[] {
  const blockers: BlockingIssue[] = [];
  const seen = new Set<string>();

  for (const link of links) {
    if (!/block/i.test(link.type?.name ?? '')) {
      continue;
    }

    if (link.inwardIssue) {
      // Target issue "is blocked by" the linked issue: linked issue is upstream.
      const linked = link.inwardIssue;
      const dedupeKey = `upstream:${linked.key}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        blockers.push({
          issue: mapJiraIssue(
            {
              id: linked.id,
              key: linked.key,
              fields: {
                ...linked.fields,
                components: linked.fields.components ?? [],
                created: linked.fields.created ?? targetIssue.created,
                updated: linked.fields.updated ?? targetIssue.updated,
              },
            },
            targetIssue.created,
            targetIssue.updated
          ),
          relationship: 'blocks',
          direction: 'upstream',
        });
      }
    }

    if (link.outwardIssue) {
      // Target issue "blocks" the linked issue: linked issue is downstream.
      const linked = link.outwardIssue;
      const dedupeKey = `downstream:${linked.key}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        blockers.push({
          issue: mapJiraIssue(
            {
              id: linked.id,
              key: linked.key,
              fields: {
                ...linked.fields,
                components: linked.fields.components ?? [],
                created: linked.fields.created ?? targetIssue.created,
                updated: linked.fields.updated ?? targetIssue.updated,
              },
            },
            targetIssue.created,
            targetIssue.updated
          ),
          relationship: 'isBlockedBy',
          direction: 'downstream',
        });
      }
    }
  }

  return blockers;
}

async function fetchLiveConfluencePages(
  issueKey: string
): Promise<ConfluencePage[]> {
  try {
    const cql = `text ~ "${escapeQueryLiteral(issueKey)}"`;
    const response = await API.asApp().requestConfluence(
      route`/wiki/rest/api/content/search?cql=${encodeURIComponent(cql)}&limit=20`,
      { signal: AbortSignal.timeout(UPSTREAM_REQUEST_TIMEOUT_MS) }
    );
    if (!response.ok) {
      console.warn(
        `ShipGuard: Confluence ADR lookup returned HTTP ${response.status}; continuing without Confluence context`
      );
      return [];
    }
    const json = (await response.json()) as ConfluenceSearchResponse;
    return (json.results ?? []).map((page) =>
      mapConfluencePage(page, issueKey)
    );
  } catch {
    // Graceful degradation: Confluence unavailable should not block the Jira gate.
    console.warn(
      'ShipGuard: Confluence ADR lookup failed; continuing without Confluence context'
    );
    return [];
  }
}

async function fetchLiveIncidents(
  targetIssue: JiraIssue
): Promise<IncidentTicket[]> {
  try {
    const jql = 'labels = "shipguard-incident" ORDER BY created DESC';
    const response = await API.asApp().requestJira(
      route`/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=summary,status,labels,created,components&maxResults=50`,
      { signal: AbortSignal.timeout(UPSTREAM_REQUEST_TIMEOUT_MS) }
    );
    if (!response.ok) {
      console.warn(
        `ShipGuard: incident search returned HTTP ${response.status}; continuing without incident context`
      );
      return [];
    }
    const json = (await response.json()) as JiraSearchResponse;
    const nowMs = Date.now();
    const incidents: IncidentTicket[] = [];

    for (const raw of json.issues ?? []) {
      const created = raw.fields.created;
      if (!created) {
        continue;
      }
      const createdMs = Date.parse(created);
      if (
        !Number.isFinite(createdMs) ||
        nowMs - createdMs > RECENT_INCIDENT_AGE_DAYS * DAY_MS
      ) {
        continue;
      }

      const labels = raw.fields.labels ?? [];
      const severityLabel = labels
        .map((label) => /^severity-p([1-4])$/i.exec(label))
        .find((m): m is RegExpExecArray => m !== null);
      if (!severityLabel) {
        continue;
      }
      const severity = `P${severityLabel[1]}` as IncidentTicket['severity'];
      const componentLabel = labels
        .map((label) => /^component-(.+)$/i.exec(label))
        .find((m): m is RegExpExecArray => m !== null);
      const component =
        componentLabel?.[1] ?? raw.fields.components?.[0]?.name ?? '';

      incidents.push({
        key: raw.key,
        summary: sanitizeUntrustedText(raw.fields.summary) as SanitizedText,
        severity,
        status: sanitizeUntrustedText(raw.fields.status.name) as SanitizedText,
        component: sanitizeUntrustedText(component) as SanitizedText,
        created,
        url: jiraIssueUrl(raw.key),
      });
    }

    // Prefer target component first if present, otherwise keep recent incidents.
    const targetComponents = new Set(targetIssue.components);
    if (targetComponents.size > 0) {
      return incidents.sort((a, b) => {
        const aMatch = targetComponents.has(a.component) ? 0 : 1;
        const bMatch = targetComponents.has(b.component) ? 0 : 1;
        return aMatch - bMatch;
      });
    }
    return incidents;
  } catch {
    console.warn(
      'ShipGuard: incident search failed; continuing without incident context'
    );
    return [];
  }
}

async function fetchLiveComponentOwners(
  projectKey: string,
  targetIssue: JiraIssue
): Promise<ComponentOwner[]> {
  try {
    const safeProjectKey = requireValidProjectKey(projectKey);
    const response = await API.asApp().requestJira(
      route`/rest/api/3/project/${safeProjectKey}/components`,
      { signal: AbortSignal.timeout(UPSTREAM_REQUEST_TIMEOUT_MS) }
    );
    if (!response.ok) {
      console.warn(
        `ShipGuard: component owner lookup returned HTTP ${response.status}; continuing without owner context`
      );
      return [];
    }
    const components = (await response.json()) as JiraComponentResponse[];
    const targetComponents = new Set(targetIssue.components);
    if (targetComponents.size === 0) {
      // No components on the target issue means no component owner can sign off.
      return [];
    }
    const relevant = (components ?? []).filter((c) =>
      targetComponents.has(sanitizeUntrustedText(c.name) as SanitizedText)
    );

    const ownerMap = new Map<string, ComponentOwner>();
    for (const component of relevant) {
      const accountId = component.lead?.accountId ?? component.leadAccountId;
      if (!accountId) {
        continue;
      }
      const validation = validateAccountId(accountId);
      if (!validation.valid || !validation.value) {
        continue;
      }
      const safeAccountId = validation.value;
      const safeComponentName = sanitizeUntrustedText(
        component.name
      ) as SanitizedText;
      const existing = ownerMap.get(safeAccountId);
      const displayName =
        component.lead?.displayName ?? existing?.displayName ?? safeAccountId;
      if (existing) {
        if (!existing.components.includes(safeComponentName)) {
          existing.components.push(safeComponentName);
        }
      } else {
        ownerMap.set(safeAccountId, {
          accountId: safeAccountId,
          displayName: sanitizeUntrustedText(displayName) as SanitizedText,
          components: [safeComponentName],
        });
      }
    }
    return Array.from(ownerMap.values());
  } catch {
    console.warn(
      'ShipGuard: component owner lookup failed; continuing without owner context'
    );
    return [];
  }
}

async function buildLiveGraphContext(
  issueKey: string
): Promise<TeamworkGraphContext> {
  const validatedKey = requireValidIssueKey(issueKey);

  const targetResponse = await API.asApp().requestJira(
    route`/rest/api/3/issue/${validatedKey}?fields=summary,status,assignee,components,created,updated,project,issuelinks,labels`,
    { signal: AbortSignal.timeout(UPSTREAM_REQUEST_TIMEOUT_MS) }
  );
  if (!targetResponse.ok) {
    throw new Error(`Jira issue lookup failed with HTTP ${targetResponse.status}`);
  }
  const targetJson = (await targetResponse.json()) as JiraIssueResponse;
  if (!targetJson?.key || !targetJson.fields?.status) {
    throw new Error('Jira issue response is missing required fields');
  }

  const now = new Date().toISOString();
  const targetIssue = mapJiraIssue(
    targetJson,
    targetJson.fields.created ?? now,
    targetJson.fields.updated ?? now
  );

  const blockers = mapBlockers(targetJson.fields.issuelinks ?? [], targetIssue);

  const linkedConfluencePages = await fetchLiveConfluencePages(validatedKey);
  const contextDrift = linkedConfluencePages
    .filter((page) => page.linkedIssueKeys.includes(validatedKey))
    .map((page) => computeDrift(page, targetIssue.created));

  const recentIncidents = await fetchLiveIncidents(targetIssue);
  const projectKey = targetJson.fields.project?.key;
  const componentOwners = projectKey
    ? await fetchLiveComponentOwners(projectKey, targetIssue)
    : [];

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
