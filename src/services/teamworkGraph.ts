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
  WorkspaceEntity,
  GateCheckId,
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

interface JiraCommentResponse {
  comments?: Array<{
    author?: { accountId?: string };
    body?: unknown;
  }>;
}

interface LiveLookupResult<T> {
  value: T;
  available: boolean;
  warning?: string;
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

/**
 * Mock workspace fixture (deterministic).
 *
 * Exposes 21 linked demo entities:
 * - 10 Jira issues: PROJ-101 (target, BLOCKED), PROJ-100 (upstream blocker),
 *   PROJ-102 (REVIEW_REQUIRED target), PROJ-103 (SAFE_TO_SHIP target),
 *   PROJ-99 (P1 incident), PROJ-104 (Done blocker), PROJ-105 (P2 different
 *   component), PROJ-106 (P3 same component), PROJ-107 (link-only), and
 *   PROJ-108 (link-only, auth-service owner sign-off fixture).
 * - 8 Confluence pages: ARCH 123456789 (stale ADR-014), 123456790 (runbook),
 *   123456791 (fresh ADR-015), 123456792 (incident postmortem),
 *   123456793 (release checklist), 123456794 (auth ADR), 123456795
 *   (API contract), 123456796 (on-call guide).
 * - 3 component owners/users: Sarah Chen (signed off for PROJ-101),
 *   Daniel Park (signed off for PROJ-108), Aisha Rahman (signed off for
 *   PROJ-103).
 *
 * Only PROJ-100, ADR-014, and PROJ-99 contribute deductions for PROJ-101, so
 * the scripted demo remains 100 - 35 - 20 - 25 = 20 / BLOCKED.
 */
const MOCK_JIRA_ISSUES: Record<string, JiraIssue> = {
  'PROJ-101': {
    key: 'PROJ-101',
    id: '10001',
    summary: sanitizeUntrustedText('Ship Checkout Service v2.4 to Production') as SanitizedText,
    status: 'In Progress',
    statusCategory: 'In Progress',
    assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d4f',
    components: ['checkout-core'],
    created: '2026-11-01T09:00:00.000Z',
    updated: '2026-11-15T14:30:00.000Z',
    url: jiraIssueUrl('PROJ-101'),
  },
  'PROJ-100': {
    key: 'PROJ-100',
    id: '10002',
    summary: sanitizeUntrustedText('Migrate Auth Token Signing Key') as SanitizedText,
    status: 'In Progress',
    statusCategory: 'In Progress',
    assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d2f',
    components: ['checkout-core'],
    created: '2026-10-20T08:00:00.000Z',
    updated: '2026-10-25T10:00:00.000Z',
    url: jiraIssueUrl('PROJ-100'),
  },
  'PROJ-102': {
    key: 'PROJ-102',
    id: '10003',
    summary: sanitizeUntrustedText('Update Merchant Dashboard for v2.4 Release') as SanitizedText,
    status: 'In Progress',
    statusCategory: 'In Progress',
    assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d5e',
    components: ['merchant-ui'],
    created: '2026-10-28T10:00:00.000Z',
    updated: '2026-10-30T10:00:00.000Z',
    url: jiraIssueUrl('PROJ-102'),
  },
  'PROJ-103': {
    key: 'PROJ-103',
    id: '10010',
    summary: sanitizeUntrustedText('Ship Catalog Service v1.8 to Production') as SanitizedText,
    status: 'In Progress',
    statusCategory: 'In Progress',
    assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d5e',
    components: ['catalog-service'],
    created: '2026-11-02T09:00:00.000Z',
    updated: '2026-11-16T12:00:00.000Z',
    url: jiraIssueUrl('PROJ-103'),
  },
  'PROJ-99': {
    key: 'PROJ-99',
    id: '10004',
    summary: sanitizeUntrustedText('P1 Checkout Latency & Timeout Incident') as SanitizedText,
    status: 'Open',
    statusCategory: 'In Progress',
    assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d4f',
    components: ['checkout-core'],
    created: '2026-11-10T08:00:00.000Z',
    updated: '2026-11-12T09:00:00.000Z',
    url: jiraIssueUrl('PROJ-99'),
  },
  'PROJ-104': {
    key: 'PROJ-104',
    id: '10005',
    summary: sanitizeUntrustedText('Complete Legacy Payment Gateway Decommission') as SanitizedText,
    status: 'Done',
    statusCategory: 'Done',
    assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d2f',
    components: ['checkout-core'],
    created: '2026-10-10T08:00:00.000Z',
    updated: '2026-10-28T17:00:00.000Z',
    url: jiraIssueUrl('PROJ-104'),
  },
  'PROJ-105': {
    key: 'PROJ-105',
    id: '10006',
    summary: sanitizeUntrustedText('P2 Merchant Dashboard Rendering Regression') as SanitizedText,
    status: 'Open',
    statusCategory: 'In Progress',
    assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d5e',
    components: ['merchant-ui'],
    created: '2026-11-12T10:00:00.000Z',
    updated: '2026-11-14T11:00:00.000Z',
    url: jiraIssueUrl('PROJ-105'),
  },
  'PROJ-106': {
    key: 'PROJ-106',
    id: '10007',
    summary: sanitizeUntrustedText('P3 Checkout Logging Format Cleanup') as SanitizedText,
    status: 'To Do',
    statusCategory: 'To Do',
    assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d4f',
    components: ['checkout-core'],
    created: '2026-11-05T12:00:00.000Z',
    updated: '2026-11-06T12:00:00.000Z',
    url: jiraIssueUrl('PROJ-106'),
  },
  'PROJ-107': {
    key: 'PROJ-107',
    id: '10008',
    summary: sanitizeUntrustedText('Link Release Notes for Checkout v2.4') as SanitizedText,
    status: 'Done',
    statusCategory: 'Done',
    assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d6a',
    components: ['checkout-core'],
    created: '2026-10-30T09:00:00.000Z',
    updated: '2026-11-14T16:00:00.000Z',
    url: jiraIssueUrl('PROJ-107'),
  },
  'PROJ-108': {
    key: 'PROJ-108',
    id: '10009',
    summary: sanitizeUntrustedText('Review Auth Service Token Contract') as SanitizedText,
    status: 'In Progress',
    statusCategory: 'In Progress',
    assigneeAccountId: '5f1a2b3c4d5e6f7a8b9c0d2f',
    components: ['auth-service'],
    created: '2026-10-22T08:00:00.000Z',
    updated: '2026-10-27T08:00:00.000Z',
    url: jiraIssueUrl('PROJ-108'),
  },
};

const MOCK_CONFLUENCE_PAGES: ConfluencePage[] = [
  {
    pageId: '123456789',
    title: sanitizeUntrustedText('ADR-014: Checkout Service Tokenization') as SanitizedText,
    spaceKey: 'ARCH',
    contentType: 'page',
    url: confluencePageUrl('ARCH', '123456789'),
    created: '2026-09-01T00:00:00.000Z',
    lastModified: '2026-09-15T00:00:00.000Z',
    isAdr: true,
    linkedIssueKeys: ['PROJ-101', 'PROJ-100', 'PROJ-108'],
  },
  {
    pageId: '123456790',
    title: sanitizeUntrustedText('Checkout Service Migration Runbook') as SanitizedText,
    spaceKey: 'ARCH',
    contentType: 'page',
    url: confluencePageUrl('ARCH', '123456790'),
    created: '2026-10-01T00:00:00.000Z',
    lastModified: '2026-11-10T00:00:00.000Z',
    isAdr: false,
    linkedIssueKeys: ['PROJ-101', 'PROJ-100', 'PROJ-104'],
  },
  {
    pageId: '123456791',
    title: sanitizeUntrustedText('ADR-015: Checkout Observability Events') as SanitizedText,
    spaceKey: 'ARCH',
    contentType: 'page',
    url: confluencePageUrl('ARCH', '123456791'),
    created: '2026-10-15T00:00:00.000Z',
    lastModified: '2026-10-28T00:00:00.000Z',
    isAdr: true,
    linkedIssueKeys: ['PROJ-101', 'PROJ-106', 'PROJ-107'],
  },
  {
    pageId: '123456792',
    title: sanitizeUntrustedText('Postmortem PROJ-99: Checkout Latency Incident') as SanitizedText,
    spaceKey: 'ARCH',
    contentType: 'page',
    url: confluencePageUrl('ARCH', '123456792'),
    created: '2026-11-11T00:00:00.000Z',
    lastModified: '2026-11-13T00:00:00.000Z',
    isAdr: false,
    linkedIssueKeys: ['PROJ-101', 'PROJ-99'],
  },
  {
    pageId: '123456793',
    title: sanitizeUntrustedText('Checkout v2.4 Release Checklist PROJ-101') as SanitizedText,
    spaceKey: 'ARCH',
    contentType: 'page',
    url: confluencePageUrl('ARCH', '123456793'),
    created: '2026-10-25T00:00:00.000Z',
    lastModified: '2026-11-12T00:00:00.000Z',
    isAdr: false,
    linkedIssueKeys: ['PROJ-101', 'PROJ-102', 'PROJ-107'],
  },
  {
    pageId: '123456794',
    title: sanitizeUntrustedText('ADR-009: Auth Token Rotation Policy PROJ-100') as SanitizedText,
    spaceKey: 'ARCH',
    contentType: 'page',
    url: confluencePageUrl('ARCH', '123456794'),
    created: '2026-08-01T00:00:00.000Z',
    lastModified: '2026-08-20T00:00:00.000Z',
    isAdr: true,
    linkedIssueKeys: ['PROJ-100', 'PROJ-108'],
  },
  {
    pageId: '123456795',
    title: sanitizeUntrustedText('Checkout API Contract PROJ-102') as SanitizedText,
    spaceKey: 'ARCH',
    contentType: 'page',
    url: confluencePageUrl('ARCH', '123456795'),
    created: '2026-10-05T00:00:00.000Z',
    lastModified: '2026-10-29T00:00:00.000Z',
    isAdr: false,
    linkedIssueKeys: ['PROJ-102', 'PROJ-107'],
  },
  {
    pageId: '123456796',
    title: sanitizeUntrustedText('On-Call Guide PROJ-99') as SanitizedText,
    spaceKey: 'ARCH',
    contentType: 'page',
    url: confluencePageUrl('ARCH', '123456796'),
    created: '2026-10-18T00:00:00.000Z',
    lastModified: '2026-11-09T00:00:00.000Z',
    isAdr: false,
    linkedIssueKeys: ['PROJ-99', 'PROJ-106'],
  },
];

const MOCK_COMPONENT_OWNERS: ComponentOwner[] = [
  {
    accountId: '5f1a2b3c4d5e6f7a8b9c0d4f',
    displayName: sanitizeUntrustedText('Sarah Chen') as SanitizedText,
    components: ['checkout-core'],
    signedOffFor: ['PROJ-101'],
  },
  {
    accountId: '5f1a2b3c4d5e6f7a8b9c0d2f',
    displayName: sanitizeUntrustedText('Daniel Park') as SanitizedText,
    components: ['auth-service'],
    signedOffFor: ['PROJ-108'],
  },
  {
    accountId: '5f1a2b3c4d5e6f7a8b9c0d5e',
    displayName: sanitizeUntrustedText('Aisha Rahman') as SanitizedText,
    components: ['merchant-ui', 'catalog-service'],
    signedOffFor: ['PROJ-103'],
  },
];

function mockIssue(key: string): JiraIssue {
  const issue = MOCK_JIRA_ISSUES[key];
  if (!issue) {
    throw new Error(`Unknown mock Jira issue: ${key}`);
  }
  return issue;
}

const MOCK_INCIDENTS: IncidentTicket[] = [
  {
    key: 'PROJ-99',
    summary: sanitizeUntrustedText('P1 Checkout Latency & Timeout Incident') as SanitizedText,
    severity: 'P1',
    status: 'Open',
    component: 'checkout-core',
    created: '2026-11-10T08:00:00.000Z',
    url: jiraIssueUrl('PROJ-99'),
  },
  {
    key: 'PROJ-105',
    summary: sanitizeUntrustedText('P2 Merchant Dashboard Rendering Regression') as SanitizedText,
    severity: 'P2',
    status: 'Open',
    component: 'merchant-ui',
    created: '2026-11-12T10:00:00.000Z',
    url: jiraIssueUrl('PROJ-105'),
  },
  {
    key: 'PROJ-106',
    summary: sanitizeUntrustedText('P3 Checkout Logging Format Cleanup') as SanitizedText,
    severity: 'P3',
    status: 'To Do',
    component: 'checkout-core',
    created: '2026-11-05T12:00:00.000Z',
    url: jiraIssueUrl('PROJ-106'),
  },
];

const MOCK_BLOCKERS: Record<string, BlockingIssue[]> = {
  'PROJ-101': [
    {
      issue: mockIssue('PROJ-100'),
      relationship: 'blocks',
      direction: 'upstream',
    },
    // A completed blocker proves the active-blocker filter in the UI.
    {
      issue: mockIssue('PROJ-104'),
      relationship: 'blocks',
      direction: 'upstream',
    },
  ],
};

function buildMockGraphContext(issueKey: string): TeamworkGraphContext {
  const validatedKey = requireValidIssueKey(issueKey);
  const targetIssue = mockIssue(validatedKey);
  const targetCreated = targetIssue.created;

  const blockerEntries = MOCK_BLOCKERS[validatedKey] ?? [];

  const linkedConfluencePages = MOCK_CONFLUENCE_PAGES.filter((page) =>
    page.linkedIssueKeys.includes(validatedKey)
  );

  const contextDrift: ContextDriftSignal[] = linkedConfluencePages.map((page) =>
    computeDrift(page, targetCreated)
  );

  // Keep the context scoped to the target's components. The scorer further
  // narrows this to P1/P2 for the incident gate and evidence list.
  const recentIncidents = MOCK_INCIDENTS.filter((incident) =>
    targetIssue.components.includes(incident.component)
  );

  const componentOwners = MOCK_COMPONENT_OWNERS.filter((owner) =>
    owner.components.some((component) => targetIssue.components.includes(component))
  );

  // Flat linked-entity list so the panel can show the whole demo graph without
  // a heavyweight graph-rendering library.
  const workspaceEntities: WorkspaceEntity[] = [
    ...Object.values(MOCK_JIRA_ISSUES).map((issue) => ({
      kind: 'jira_issue' as const,
      ref: issue.key,
      label: `Jira ${issue.key}`,
      detail: `${issue.summary} [${issue.status}] — ${issue.components.join(', ') || 'no component'}`,
      url: issue.url,
    })),
    ...MOCK_CONFLUENCE_PAGES.map((page) => ({
      kind: 'confluence_page' as const,
      ref: page.pageId,
      label: `Confluence ${page.pageId}`,
      detail: `${page.title} — links ${page.linkedIssueKeys.join(', ')}`,
      url: page.url,
    })),
    ...MOCK_COMPONENT_OWNERS.map((owner) => ({
      kind: 'component_owner' as const,
      ref: owner.accountId,
      label: owner.displayName,
      detail: `Owner of ${owner.components.join(', ')}`,
      url: '',
    })),
  ];

  return {
    targetIssue,
    blockers: blockerEntries,
    linkedConfluencePages,
    contextDrift,
    recentIncidents,
    componentOwners,
    workspaceEntities,
    queriedAt: new Date().toISOString(),
    source: 'mock',
    warnings: [
      'MOCK DEMO: deterministic fixture data; no live Jira or Confluence records were read.',
    ],
    unavailableChecks: [],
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
): Promise<LiveLookupResult<ConfluencePage[]>> {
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
      return {
        value: [],
        available: false,
        warning:
          'Confluence context unavailable; ADR freshness is marked UNAVAILABLE.',
      };
    }
    const json = (await response.json()) as ConfluenceSearchResponse;
    return {
      value: (json.results ?? []).map((page) =>
        mapConfluencePage(page, issueKey)
      ),
      available: true,
    };
  } catch {
    // Graceful degradation: Confluence unavailable should not block the Jira gate.
    console.warn(
      'ShipGuard: Confluence ADR lookup failed; continuing without Confluence context'
    );
    return {
      value: [],
      available: false,
      warning:
        'Confluence context unavailable; ADR freshness is marked UNAVAILABLE.',
    };
  }
}

async function fetchLiveIncidents(
  targetIssue: JiraIssue
): Promise<LiveLookupResult<IncidentTicket[]>> {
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
      return {
        value: [],
        available: false,
        warning:
          'Incident context unavailable; incident history is marked UNAVAILABLE.',
      };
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
      return {
        value: incidents.sort((a, b) => {
          const aMatch = targetComponents.has(a.component) ? 0 : 1;
          const bMatch = targetComponents.has(b.component) ? 0 : 1;
          return aMatch - bMatch;
        }),
        available: true,
      };
    }
    return { value: incidents, available: true };
  } catch {
    console.warn(
      'ShipGuard: incident search failed; continuing without incident context'
    );
    return {
      value: [],
      available: false,
      warning:
        'Incident context unavailable; incident history is marked UNAVAILABLE.',
    };
  }
}

const OWNER_SIGN_OFF_MARKER = /\bshipguard\s+sign[-\s]?off\b/i;

function extractTextFromAdf(body: unknown): string {
  if (typeof body === 'string') {
    return body;
  }
  if (Array.isArray(body)) {
    return body.map(extractTextFromAdf).filter(Boolean).join(' ');
  }
  if (body && typeof body === 'object') {
    const node = body as { text?: unknown; content?: unknown };
    const parts: string[] = [];
    if (typeof node.text === 'string') {
      parts.push(node.text);
    }
    if (node.content !== undefined) {
      parts.push(extractTextFromAdf(node.content));
    }
    return parts.filter(Boolean).join(' ');
  }
  return '';
}

async function fetchLiveOwnerSignOffs(
  issueKey: string,
  owners: ComponentOwner[]
): Promise<LiveLookupResult<ComponentOwner[]>> {
  if (owners.length === 0) {
    return { value: owners, available: true };
  }
  try {
    const response = await API.asApp().requestJira(
      route`/rest/api/3/issue/${issueKey}/comment?maxResults=100&orderBy=-created`,
      { signal: AbortSignal.timeout(UPSTREAM_REQUEST_TIMEOUT_MS) }
    );
    if (!response.ok) {
      console.warn(
        `ShipGuard: owner sign-off comment lookup returned HTTP ${response.status}; owner sign-off marked unavailable`
      );
      return {
        value: owners,
        available: false,
        warning:
          'Owner sign-off comments unavailable; owner sign-off is marked UNAVAILABLE.',
      };
    }
    const json = (await response.json()) as JiraCommentResponse;
    const signedOffAuthors = new Set<string>();
    for (const comment of json.comments ?? []) {
      const rawAuthorId = comment.author?.accountId;
      if (!rawAuthorId) {
        continue;
      }
      const authorValidation = validateAccountId(rawAuthorId);
      if (!authorValidation.valid || !authorValidation.value) {
        continue;
      }
      const text = extractTextFromAdf(comment.body);
      if (OWNER_SIGN_OFF_MARKER.test(text)) {
        signedOffAuthors.add(authorValidation.value);
      }
    }
    return {
      value: owners.map((owner) => ({
        ...owner,
        signedOffFor: signedOffAuthors.has(owner.accountId) ? [issueKey] : [],
      })),
      available: true,
    };
  } catch {
    console.warn(
      'ShipGuard: owner sign-off comment lookup failed; owner sign-off marked unavailable'
    );
    return {
      value: owners,
      available: false,
      warning:
        'Owner sign-off comments unavailable; owner sign-off is marked UNAVAILABLE.',
    };
  }
}

async function fetchLiveComponentOwners(
  projectKey: string,
  targetIssue: JiraIssue,
  issueKey: string
): Promise<LiveLookupResult<ComponentOwner[]>> {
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
      return {
        value: [],
        available: false,
        warning:
          'Component owner directory unavailable; owner sign-off is marked UNAVAILABLE.',
      };
    }
    const components = (await response.json()) as JiraComponentResponse[];
    const targetComponents = new Set(targetIssue.components);
    if (targetComponents.size === 0) {
      // No components on the target issue means no component owner can sign off.
      return { value: [], available: true };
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
          signedOffFor: [],
        });
      }
    }
    return fetchLiveOwnerSignOffs(issueKey, Array.from(ownerMap.values()));
  } catch {
    console.warn(
      'ShipGuard: component owner lookup failed; continuing without owner context'
    );
    return {
      value: [],
      available: false,
      warning:
        'Component owner directory unavailable; owner sign-off is marked UNAVAILABLE.',
    };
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
  const warnings: string[] = [];
  const unavailableChecks: GateCheckId[] = [];

  const confluenceResult = await fetchLiveConfluencePages(validatedKey);
  const linkedConfluencePages = confluenceResult.value.filter((page) =>
    page.linkedIssueKeys.includes(validatedKey)
  );
  if (!confluenceResult.available) {
    unavailableChecks.push('adrFreshness');
    if (confluenceResult.warning) {
      warnings.push(confluenceResult.warning);
    }
  }
  const contextDrift = linkedConfluencePages.map((page) =>
    computeDrift(page, targetIssue.created)
  );

  const incidentResult = await fetchLiveIncidents(targetIssue);
  if (!incidentResult.available) {
    unavailableChecks.push('incidentHistory');
    if (incidentResult.warning) {
      warnings.push(incidentResult.warning);
    }
  }

  const projectKey = targetJson.fields.project?.key;
  let componentOwners: ComponentOwner[] = [];
  if (!projectKey) {
    unavailableChecks.push('ownerSignOff');
    warnings.push(
      'Project key missing from the issue response; owner sign-off is marked UNAVAILABLE.'
    );
  } else {
    const ownerResult = await fetchLiveComponentOwners(
      projectKey,
      targetIssue,
      validatedKey
    );
    componentOwners = ownerResult.value;
    if (!ownerResult.available) {
      unavailableChecks.push('ownerSignOff');
      if (ownerResult.warning) {
        warnings.push(ownerResult.warning);
      }
    }
  }

  return {
    targetIssue,
    blockers,
    linkedConfluencePages,
    contextDrift,
    recentIncidents: incidentResult.value,
    componentOwners,
    queriedAt: new Date().toISOString(),
    source: 'live',
    warnings,
    unavailableChecks,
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
