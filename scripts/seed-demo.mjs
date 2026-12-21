/**
 * ShipGuard Demo Data Seeder
 * Populates realistic cross-product context on a Jira + Confluence site.
 *
 * Required environment variables:
 *   ATLASSIAN_SITE      - https://<subdomain>.atlassian.net
 *   ATLASSIAN_EMAIL     - Atlassian account email (Classic API token account)
 *   ATLASSIAN_API_TOKEN - Classic (unscoped) Atlassian API token
 *
 * Optional flag:
 *   --switch-live       - Print the commands to switch ShipGuard to live mode
 *
 * Key alignment:
 *   The deterministic mock fixtures use PROJ-99 through PROJ-108. Jira assigns
 *   issue keys sequentially per project, so a fresh project starts at PROJ-1.
 *   This seeder aligns the project counter to PROJ-99 with temporary spacer
 *   issues labeled "shipguard-seed-spacer", creates the demo fixtures in key
 *   order, and then best-effort deletes the spacers (bulk delete API, falling
 *   back to single-issue delete).
 */

function normalizeSiteUrl(raw) {
  try {
    const url = new URL(raw);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      return '';
    }
    const host = url.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      host.endsWith('.localhost') ||
      host === '169.254.169.254' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)
    ) {
      return '';
    }
    return url.origin;
  } catch {
    return '';
  }
}

const RAW_SITE_URL = (process.env.ATLASSIAN_SITE || '').trim();
const BASE_URL = normalizeSiteUrl(RAW_SITE_URL);
const EMAIL = (process.env.ATLASSIAN_EMAIL || '').trim();
const API_TOKEN = (process.env.ATLASSIAN_API_TOKEN || '').trim();

if (!RAW_SITE_URL || !EMAIL || !API_TOKEN) {
  console.error(
    'Missing required env vars: ATLASSIAN_SITE, ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN'
  );
  process.exit(1);
}

if (!BASE_URL) {
  console.error('ATLASSIAN_SITE must be a public HTTPS URL (https://<subdomain>.atlassian.net)');
  process.exit(1);
}

if (
  EMAIL.includes('<') ||
  EMAIL.includes('>') ||
  /\s/.test(EMAIL) ||
  !EMAIL.includes('@')
) {
  console.error(
    'ATLASSIAN_EMAIL must be the real Atlassian account email with no angle brackets or whitespace'
  );
  process.exit(1);
}

if (API_TOKEN.includes('<') || API_TOKEN.includes('>') || !/^[\x21-\x7E]+$/.test(API_TOKEN)) {
  console.error(
    'ATLASSIAN_API_TOKEN must be a real Classic API token with no angle brackets, whitespace, or control characters'
  );
  process.exit(1);
}

const BASIC_AUTH = Buffer.from(`${EMAIL}:${API_TOKEN}`).toString('base64');

const SPACE_KEY = 'ARCH';
const PROJECT_KEY = 'PROJ';
const ADR_TITLE = 'ADR-014: Checkout Service Tokenization';
const OWNER_SIGN_OFF_MARKER = 'ShipGuard sign-off';
const SPACER_LABEL = 'shipguard-seed-spacer';
const PROJECT_TEMPLATE_KEY = 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic';
const COMPONENT_CONFIGS = [
  {
    name: 'checkout-core',
    description: 'Checkout service release component for ShipGuard demo.',
  },
  {
    name: 'merchant-ui',
    description: 'Merchant dashboard component for ShipGuard review-tier demo.',
  },
  {
    name: 'catalog-service',
    description: 'Catalog service component for ShipGuard safe-tier demo.',
  },
  {
    name: 'auth-service',
    description: 'Auth service token contract component for ShipGuard owner demo.',
  },
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeQueryLiteral(value) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

async function fetchAtlassian(path, options = {}, timeoutMs = 30000) {
  if (typeof path !== 'string' || !path.startsWith('/')) {
    throw new Error('Invalid API path');
  }
  const url = `${BASE_URL}${path}`;
  let response;
  for (let attempt = 0; ; attempt += 1) {
    response = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: `Basic ${BASIC_AUTH}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    if (response.status === 429 && attempt < 3) {
      const retryAfter = Number.parseInt(response.headers.get('retry-after') || '', 10);
      const waitMs =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter, 30) * 1000
          : 2000 * (attempt + 1);
      await sleep(waitMs);
      continue;
    }
    break;
  }

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const detail =
      typeof data === 'string' ? data.slice(0, 300) : JSON.stringify(data).slice(0, 300);
    let hint = '';
    if (response.status === 401 || response.status === 403) {
      if (path.startsWith('/wiki/')) {
        hint =
          ' Hint: activate/join Confluence for this account and site, use the Atlassian account email with a Classic (unscoped) API token, and check for extra whitespace or angle brackets.';
      } else if (path.startsWith('/rest/api/3/myself')) {
        hint =
          ' Hint: use the Atlassian account email with a Classic (unscoped) API token on the direct site URL; check for extra whitespace, angle brackets, or a token from another account.';
      } else if (path === '/rest/api/3/project' && options.method === 'POST') {
        hint =
          ' Hint: creating the project requires Administer Jira permission; create a software Kanban project with key PROJ in the browser and rerun.';
      } else {
        hint = ' Hint: confirm the account has permission on this site and product.';
      }
    }
    const error = new Error(`API error ${response.status} for ${path}: ${detail}${hint}`);
    error.status = response.status;
    throw error;
  }

  return data;
}

/* ======================================================================== */
/* Step 1: Confluence space ARCH                                            */
/* ======================================================================== */

async function ensureConfluenceSpace() {
  try {
    const existing = await fetchAtlassian(`/wiki/rest/api/space/${SPACE_KEY}`);
    console.log(`Confluence space ${SPACE_KEY} already exists (id: ${existing.id})`);
    return existing;
  } catch (err) {
    if (err?.status !== 404) {
      throw err;
    }
  }

  const space = await fetchAtlassian('/wiki/rest/api/space', {
    method: 'POST',
    body: JSON.stringify({
      key: SPACE_KEY,
      name: 'Architecture',
      description: {
        plain: {
          value: 'Architecture Decision Records and runbooks for ShipGuard demo.',
          representation: 'plain',
        },
      },
    }),
  });
  console.log(`Confluence space ${space.key} created`);
  return space;
}

/* ======================================================================== */
/* Step 2: Confluence ADR page                                              */
/* ======================================================================== */

async function ensureConfluenceAdr() {
  const cql = `space = "${SPACE_KEY}" AND title = "${escapeQueryLiteral(ADR_TITLE)}"`;
  try {
    const search = await fetchAtlassian(
      `/wiki/rest/api/content/search?cql=${encodeURIComponent(cql)}&limit=1`
    );
    if (search?.results?.length > 0) {
      const page = search.results[0];
      console.log(`Confluence ADR page already exists (id: ${page.id})`);
      return page;
    }
  } catch (err) {
    // Only a missing search resource should fall through to page creation.
    if (err?.status !== 404) {
      throw err;
    }
  }

  const body = `
<h2>Architecture Decision Record - ADR-014</h2>
<p><strong>Title:</strong> Checkout Service Tokenization</p>
<p><strong>Status:</strong> Accepted</p>
<p><strong>Date:</strong> 2026-11-01</p>
<p><strong>Linked issues:</strong> PROJ-101, PROJ-100, PROJ-108</p>
<h3>Context</h3>
<p>The checkout service needs to tokenize payment credentials to reduce PCI DSS scope.</p>
<h3>Decision</h3>
<p>Use Stripe Payment Elements with client-side tokenization. All sensitive card data is handled by Stripe and never touches our servers.</p>
<h3>Consequences</h3>
<p>Positive: reduced compliance scope and improved security.</p>
<p>Negative: Stripe SDK dependency and vendor lock-in.</p>
`.trim();

  const page = await fetchAtlassian('/wiki/rest/api/content', {
    method: 'POST',
    body: JSON.stringify({
      type: 'page',
      title: ADR_TITLE,
      space: { key: SPACE_KEY },
      body: {
        storage: {
          value: body,
          representation: 'storage',
        },
      },
    }),
  });
  console.log(`Confluence ADR page created (id: ${page.id})`);
  return page;
}

/* ======================================================================== */
/* Step 3: Jira project, components, issue types                           */
/* ======================================================================== */

async function ensureJiraProject(accountId) {
  try {
    const existing = await fetchAtlassian(`/rest/api/3/project/${PROJECT_KEY}`);
    console.log(`Jira project ${PROJECT_KEY} already exists (id: ${existing.id})`);
    return existing;
  } catch (err) {
    if (err?.status !== 404) {
      throw err;
    }
  }

  const project = await fetchAtlassian('/rest/api/3/project', {
    method: 'POST',
    body: JSON.stringify({
      key: PROJECT_KEY,
      name: 'ShipGuard Demo Project',
      projectTypeKey: 'software',
      projectTemplateKey: PROJECT_TEMPLATE_KEY,
      leadAccountId: accountId,
      assigneeType: 'PROJECT_LEAD',
    }),
  });
  console.log(`Jira project ${project.key} created (id: ${project.id})`);
  // The create-project response only contains identifiers; fetch the full
  // project record so issueTypes are available to callers.
  return fetchAtlassian(`/rest/api/3/project/${PROJECT_KEY}`);
}

async function ensureComponent(project, name, description, accountId) {
  try {
    const components = await fetchAtlassian(
      `/rest/api/3/project/${PROJECT_KEY}/components`
    );
    const existing = (components || []).find((c) => c.name === name);
    if (existing) {
      console.log(`Jira component ${name} already exists (id: ${existing.id})`);
      return existing;
    }
  } catch (err) {
    // Only a missing components resource may fall through to creation; do not
    // risk creating duplicates after a transient lookup failure.
    if (err?.status !== 404) {
      throw err;
    }
  }

  try {
    const created = await fetchAtlassian('/rest/api/3/component', {
      method: 'POST',
      body: JSON.stringify({
        name,
        description,
        leadAccountId: accountId,
        project: project.id,
      }),
    });
    console.log(`Jira component ${name} created (id: ${created.id})`);
    return created;
  } catch (err) {
    console.warn(
      `Could not create component ${name}; continuing without it: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
    return null;
  }
}

function pickIssueType(project, preferredNames) {
  const issueTypes = (project.issueTypes || []).filter(
    (it) => it.subtask !== true && it.hierarchyLevel !== -1
  );
  for (const name of preferredNames) {
    const found = issueTypes.find((it) => it.name === name);
    if (found) {
      return found;
    }
  }
  if (issueTypes.length === 0) {
    throw new Error(`Project ${PROJECT_KEY} has no non-subtask issue types`);
  }
  return issueTypes[0];
}

/* ======================================================================== */
/* Step 4: Key alignment and idempotent Jira demo issues                    */
/* ======================================================================== */

function simpleAdfDoc(text) {
  return {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text }],
      },
    ],
  };
}

function issueNumber(key) {
  const match = new RegExp(`^${PROJECT_KEY}-(\\d+)$`).exec(key);
  return match ? Number(match[1]) : null;
}

async function fetchAllProjectIssues() {
  const issues = [];
  let nextPageToken = '';
  for (let page = 0; page < 20; page += 1) {
    const jql = `project = ${PROJECT_KEY} ORDER BY key ASC`;
    const params = [
      `jql=${encodeURIComponent(jql)}`,
      `fields=${encodeURIComponent('key,summary,labels')}`,
      'maxResults=1000',
    ];
    if (nextPageToken) {
      params.push(`nextPageToken=${encodeURIComponent(nextPageToken)}`);
    }
    const data = await fetchAtlassian(`/rest/api/3/search/jql?${params.join('&')}`);
    issues.push(...(data?.issues ?? []));
    if (!data?.nextPageToken || data.isLast) {
      break;
    }
    nextPageToken = data.nextPageToken;
  }
  return issues;
}

function buildFixtureDefs(components, taskType, storyType, adrUrl) {
  const componentFields = (name) =>
    components[name] ? { components: [{ id: components[name].id }] } : {};

  return [
    {
      key: 'PROJ-99',
      summary: 'P1 Checkout Latency & Timeout Incident',
      fields: {
        project: { key: PROJECT_KEY },
        summary: 'P1 Checkout Latency & Timeout Incident',
        issuetype: { id: taskType.id },
        labels: ['shipguard-incident', 'severity-p1', 'component-checkout-core'],
        ...componentFields('checkout-core'),
        description: simpleAdfDoc(
          'P1 incident: checkout service experienced high latency and timeouts. Root cause: connection pool exhaustion.'
        ),
      },
    },
    {
      key: 'PROJ-100',
      summary: 'Migrate Auth Token Signing Key',
      fields: {
        project: { key: PROJECT_KEY },
        summary: 'Migrate Auth Token Signing Key',
        issuetype: { id: taskType.id },
        labels: ['shipguard-blocker'],
        ...componentFields('checkout-core'),
        description: simpleAdfDoc(
          'Rotate and migrate the JWT signing key used by the checkout service. This blocks the checkout service release.'
        ),
      },
    },
    {
      key: 'PROJ-101',
      summary: 'Ship Checkout Service v2.4 to Production',
      fields: {
        project: { key: PROJECT_KEY },
        summary: 'Ship Checkout Service v2.4 to Production',
        issuetype: { id: storyType.id },
        labels: ['shipguard-release'],
        ...componentFields('checkout-core'),
        description: {
          type: 'doc',
          version: 1,
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Release checkout service v2.4 to production. Depends on the auth token key migration issue.',
                },
              ],
            },
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: `Architecture Decision Record: ${adrUrl}`,
                },
              ],
            },
          ],
        },
      },
    },
    {
      key: 'PROJ-102',
      summary: 'Update Merchant Dashboard for v2.4 Release',
      fields: {
        project: { key: PROJECT_KEY },
        summary: 'Update Merchant Dashboard for v2.4 Release',
        issuetype: { id: storyType.id },
        labels: ['shipguard-release'],
        ...componentFields('merchant-ui'),
        description: simpleAdfDoc(
          'Release merchant dashboard updates for v2.4. The linked P2 rendering incident and missing owner sign-off require review.'
        ),
      },
    },
    {
      key: 'PROJ-103',
      summary: 'Ship Catalog Service v1.8 to Production',
      fields: {
        project: { key: PROJECT_KEY },
        summary: 'Ship Catalog Service v1.8 to Production',
        issuetype: { id: storyType.id },
        labels: ['shipguard-release'],
        ...componentFields('catalog-service'),
        description: simpleAdfDoc(
          'Release catalog service v1.8 to production after owner sign-off and clean incident and ADR checks.'
        ),
      },
    },
    {
      key: 'PROJ-104',
      summary: 'Complete Legacy Payment Gateway Decommission',
      fields: {
        project: { key: PROJECT_KEY },
        summary: 'Complete Legacy Payment Gateway Decommission',
        issuetype: { id: taskType.id },
        labels: ['shipguard-blocker', 'shipguard-completed'],
        ...componentFields('checkout-core'),
        description: simpleAdfDoc(
          'Completed legacy payment gateway decommission tied to the checkout service release.'
        ),
      },
      transitionTo: 'Done',
    },
    {
      key: 'PROJ-105',
      summary: 'P2 Merchant Dashboard Rendering Regression',
      fields: {
        project: { key: PROJECT_KEY },
        summary: 'P2 Merchant Dashboard Rendering Regression',
        issuetype: { id: taskType.id },
        labels: ['shipguard-incident', 'severity-p2', 'component-merchant-ui'],
        ...componentFields('merchant-ui'),
        description: simpleAdfDoc(
          'P2 incident: merchant dashboard rendered stale balances after the previous deployment.'
        ),
      },
    },
    {
      key: 'PROJ-106',
      summary: 'P3 Checkout Logging Format Cleanup',
      fields: {
        project: { key: PROJECT_KEY },
        summary: 'P3 Checkout Logging Format Cleanup',
        issuetype: { id: taskType.id },
        labels: ['shipguard-incident', 'severity-p3', 'component-checkout-core'],
        ...componentFields('checkout-core'),
        description: simpleAdfDoc(
          'P3 low-severity logging format cleanup for checkout; not gate-relevant.'
        ),
      },
    },
    {
      key: 'PROJ-107',
      summary: 'Link Release Notes for Checkout v2.4',
      fields: {
        project: { key: PROJECT_KEY },
        summary: 'Link Release Notes for Checkout v2.4',
        issuetype: { id: taskType.id },
        labels: ['shipguard-release-notes'],
        ...componentFields('checkout-core'),
        description: simpleAdfDoc(
          'Completed task to link release notes for checkout v2.4.'
        ),
      },
      transitionTo: 'Done',
    },
    {
      key: 'PROJ-108',
      summary: 'Review Auth Service Token Contract',
      fields: {
        project: { key: PROJECT_KEY },
        summary: 'Review Auth Service Token Contract',
        issuetype: { id: taskType.id },
        labels: ['shipguard-auth'],
        ...componentFields('auth-service'),
        description: simpleAdfDoc(
          'Review and sign off the auth service token contract linked to the checkout release.'
        ),
      },
      transitionTo: 'In Progress',
    },
  ];
}

async function createSpacerIssues(startNumber, endNumber, taskType) {
  const expectedKeys = [];
  for (let number = startNumber; number <= endNumber; number += 1) {
    expectedKeys.push(`${PROJECT_KEY}-${number}`);
  }
  const updates = expectedKeys.map((_, index) => ({
    fields: {
      project: { key: PROJECT_KEY },
      issuetype: { id: taskType.id },
      summary: `ShipGuard seed spacer ${String(startNumber + index).padStart(3, '0')}`,
      labels: [SPACER_LABEL],
      description: simpleAdfDoc('Temporary ShipGuard demo key-alignment spacer. Safe to delete.'),
    },
  }));

  const created = [];
  for (let offset = 0; offset < updates.length; offset += 50) {
    const chunk = updates.slice(offset, offset + 50);
    const expectedChunkKeys = expectedKeys.slice(offset, offset + chunk.length).sort();
    const response = await fetchAtlassian(
      '/rest/api/3/issue/bulk',
      {
        method: 'POST',
        body: JSON.stringify({ issueUpdates: chunk }),
      },
      60000
    );
    const createdIssues = response?.issues ?? [];
    const actualKeys = createdIssues.map((issue) => issue.key).sort();
    if (
      (response?.errors ?? []).length > 0 ||
      actualKeys.length !== expectedChunkKeys.length ||
      actualKeys.some((key, index) => key !== expectedChunkKeys[index])
    ) {
      throw new Error(
        `Unexpected Jira key numbering while aligning demo keys. Expected ${expectedChunkKeys[0]}..${expectedChunkKeys[expectedChunkKeys.length - 1]}, got ${actualKeys.join(', ') || 'none'}. No fixture issues were created; delete project ${PROJECT_KEY} or its ${SPACER_LABEL} issues and rerun.`
      );
    }
    created.push(...createdIssues);
  }
  return created;
}

async function ensureDemoIssues(fixtureDefs, taskType) {
  const existingIssues = await fetchAllProjectIssues();
  const byKey = new Map();
  const bySummary = new Map();
  for (const issue of existingIssues) {
    byKey.set(issue.key, issue);
    const summary = (issue.fields?.summary || '').trim();
    if (summary) {
      bySummary.set(summary, issue);
    }
  }

  for (const def of fixtureDefs) {
    const existingForSummary = bySummary.get(def.summary);
    const existingForKey = byKey.get(def.key);
    if (existingForSummary && existingForSummary.key !== def.key) {
      throw new Error(
        `Existing issue "${def.summary}" is ${existingForSummary.key}, but the ShipGuard mock demo requires ${def.key}. Use a fresh ${PROJECT_KEY} project or remove the mismatch.`
      );
    }
    if (
      existingForKey &&
      (existingForKey.fields?.summary || '').trim() !== def.summary
    ) {
      throw new Error(
        `Jira key ${def.key} is already used by "${existingForKey.fields?.summary || 'unknown'}", but the ShipGuard mock demo needs ${def.key} for "${def.summary}". Use a fresh ${PROJECT_KEY} project.`
      );
    }
  }

  const existingSpacerKeys = existingIssues
    .filter((issue) => (issue.fields?.labels || []).includes(SPACER_LABEL))
    .map((issue) => issue.key);
  const missingDefs = fixtureDefs.filter((def) => !bySummary.has(def.summary));
  const fixtureByKey = new Map();

  if (missingDefs.length === 0) {
    for (const def of fixtureDefs) {
      fixtureByKey.set(def.key, byKey.get(def.key));
    }
    return { fixtureByKey, spacerKeys: existingSpacerKeys };
  }

  let maxNumber = 0;
  for (const issue of existingIssues) {
    const number = issueNumber(issue.key);
    if (number !== null && number > maxNumber) {
      maxNumber = number;
    }
  }
  let nextNumber = maxNumber + 1;
  const firstMissingNumber = Math.min(...missingDefs.map((def) => issueNumber(def.key)));
  const createdSpacerKeys = [];

  if (nextNumber < firstMissingNumber) {
    const spacers = await createSpacerIssues(nextNumber, firstMissingNumber - 1, taskType);
    for (const spacer of spacers) {
      createdSpacerKeys.push(spacer.key);
    }
    console.log(
      `Aligned Jira issue numbering to ${PROJECT_KEY}-${firstMissingNumber}: created ${spacers.length} temporary spacer issue(s) labeled ${SPACER_LABEL}.`
    );
    nextNumber = firstMissingNumber;
  } else if (nextNumber > firstMissingNumber) {
    throw new Error(
      `Next Jira issue would be ${PROJECT_KEY}-${nextNumber}, but the ShipGuard mock demo needs ${PROJECT_KEY}-${firstMissingNumber}. Keys are sequential and previous keys may be missing; use a fresh ${PROJECT_KEY} project.`
    );
  }

  for (const def of fixtureDefs) {
    const existing = bySummary.get(def.summary);
    if (existing) {
      fixtureByKey.set(def.key, existing);
      continue;
    }
    if (nextNumber !== issueNumber(def.key)) {
      throw new Error(
        `Internal key alignment error: next key is ${PROJECT_KEY}-${nextNumber}, expected ${def.key}.`
      );
    }
    const created = await fetchAtlassian('/rest/api/3/issue', {
      method: 'POST',
      body: JSON.stringify({ fields: def.fields }),
    });
    if (created?.key !== def.key) {
      throw new Error(
        `Jira created ${created?.key || 'an unknown key'} instead of ${def.key}. Use a fresh ${PROJECT_KEY} project.`
      );
    }
    console.log(`Jira issue created: ${created.key} - ${def.summary}`);
    fixtureByKey.set(def.key, created);
    nextNumber += 1;
  }

  return {
    fixtureByKey,
    spacerKeys: [...existingSpacerKeys, ...createdSpacerKeys],
  };
}

async function cleanupSpacerIssues(spacerKeys) {
  const uniqueKeys = [...new Set(spacerKeys)];
  if (uniqueKeys.length === 0) {
    return { deleted: 0, remaining: 0 };
  }

  try {
    const start = await fetchAtlassian(
      '/rest/api/3/bulk/issues/delete',
      {
        method: 'POST',
        body: JSON.stringify({
          selectedIssueIdsOrKeys: uniqueKeys,
          sendBulkNotification: false,
        }),
      },
      30000
    );
    const taskId = start?.taskId;
    if (taskId) {
      for (let attempt = 0; attempt < 60; attempt += 1) {
        await sleep(1000);
        let progress;
        try {
          progress = await fetchAtlassian(
            `/rest/api/3/bulk/queue/${encodeURIComponent(taskId)}`
          );
        } catch {
          break;
        }
        const status = String(progress?.status || '').toUpperCase();
        if (status === 'COMPLETE' || status === 'COMPLETED') {
          if (Number(progress?.invalidOrInaccessibleIssueCount || 0) === 0) {
            return { deleted: uniqueKeys.length, remaining: 0 };
          }
          break;
        }
        if (status === 'FAILED' || status === 'CANCELLED') {
          break;
        }
      }
    }
  } catch (err) {
    const status = err?.status ? `HTTP ${err.status}` : 'request failed';
    console.warn(`Bulk spacer cleanup unavailable (${status}); trying single-issue cleanup.`);
  }

  let deleted = 0;
  let warningCount = 0;
  for (const key of uniqueKeys) {
    try {
      await fetchAtlassian(`/rest/api/3/issue/${encodeURIComponent(key)}`, {
        method: 'DELETE',
      });
      deleted += 1;
    } catch (err) {
      if (err?.status === 404) {
        deleted += 1;
        continue;
      }
      if (warningCount < 3) {
        console.warn(
          `Could not delete spacer ${key}: ${err instanceof Error ? err.message : String(err)}`
        );
        warningCount += 1;
      }
      if (err?.status === 401 || err?.status === 403) {
        break;
      }
    }
  }
  return { deleted, remaining: uniqueKeys.length - deleted };
}

/* ======================================================================== */
/* Step 5: Linking, transitions, and sign-off comments                      */
/* ======================================================================== */

async function transitionIfPossible(issueKey, targetStatusName) {
  try {
    const data = await fetchAtlassian(
      `/rest/api/3/issue/${issueKey}/transitions`
    );
    const target = (data.transitions || []).find(
      (t) =>
        t.name?.toLowerCase() === targetStatusName.toLowerCase() ||
        t.to?.name?.toLowerCase() === targetStatusName.toLowerCase()
    );
    if (!target) {
      return;
    }
    await fetchAtlassian(`/rest/api/3/issue/${issueKey}/transitions`, {
      method: 'POST',
      body: JSON.stringify({ transition: { id: target.id } }),
    });
  } catch {
    // Workflow transitions differ by project; leave the issue in its default status.
  }
}

async function ensureBlocksLink(blockingIssue, targetIssue) {
  try {
    const target = await fetchAtlassian(
      `/rest/api/3/issue/${targetIssue.key}?fields=issuelinks`
    );
    const alreadyLinked = (target?.fields?.issuelinks || []).some(
      (link) =>
        link.inwardIssue?.key === blockingIssue.key ||
        link.outwardIssue?.key === blockingIssue.key
    );
    if (alreadyLinked) {
      console.log(`${blockingIssue.key} already links to ${targetIssue.key}`);
      return;
    }
  } catch (err) {
    // Do not risk creating a duplicate link after a transient lookup failure.
    if (err?.status !== 404) {
      throw err;
    }
  }

  // "Blocks" outward description is "blocks": blocker is outward, target is inward.
  await fetchAtlassian('/rest/api/3/issueLink', {
    method: 'POST',
    body: JSON.stringify({
      type: { name: 'Blocks' },
      outwardIssue: { id: blockingIssue.id },
      inwardIssue: { id: targetIssue.id },
    }),
  });
  console.log(`Linked ${blockingIssue.key} as blocking ${targetIssue.key}`);
}

function textFromBody(body) {
  if (typeof body === 'string') {
    return body;
  }
  if (Array.isArray(body)) {
    return body.map(textFromBody).filter(Boolean).join(' ');
  }
  if (body && typeof body === 'object') {
    const parts = [];
    if (typeof body.text === 'string') {
      parts.push(body.text);
    }
    if (body.content) {
      parts.push(textFromBody(body.content));
    }
    return parts.filter(Boolean).join(' ');
  }
  return '';
}

async function ensureSignOffComment(issueKey, accountId, note) {
  const markerRegex = /\bshipguard\s+sign[-\s]?off\b/i;
  try {
    const data = await fetchAtlassian(
      `/rest/api/3/issue/${issueKey}/comment?maxResults=100&orderBy=-created`
    );
    const existing = (data.comments || []).find(
      (comment) =>
        comment.author?.accountId === accountId &&
        markerRegex.test(textFromBody(comment.body))
    );
    if (existing) {
      console.log(`Owner sign-off comment already exists on ${issueKey}`);
      return;
    }
  } catch (err) {
    if (err?.status !== 404) {
      throw err;
    }
  }

  await fetchAtlassian(`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    body: JSON.stringify({
      body: {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: `${OWNER_SIGN_OFF_MARKER}: ${note}`,
              },
            ],
          },
        ],
      },
    }),
  });
  console.log(`Owner sign-off comment added to ${issueKey}`);
}

/* ======================================================================== */
/* Main                                                                     */
/* ======================================================================== */

async function main() {
  console.log('=== ShipGuard Demo Data Seeder ===\n');

  const myself = await fetchAtlassian('/rest/api/3/myself');
  if (!myself?.accountId) {
    throw new Error('Could not resolve the Atlassian account ID via /myself');
  }
  console.log('Authenticated Atlassian user');

  const space = await ensureConfluenceSpace();
  const adrPage = await ensureConfluenceAdr();
  const adrUrl = `${BASE_URL}/wiki/spaces/${space.key}/pages/${adrPage.id}`;

  const project = await ensureJiraProject(myself.accountId);
  const components = {};
  for (const config of COMPONENT_CONFIGS) {
    components[config.name] = await ensureComponent(
      project,
      config.name,
      config.description,
      myself.accountId
    );
  }
  const storyType = pickIssueType(project, ['Story', 'Task']);
  const taskType = pickIssueType(project, ['Task', 'Story']);

  const fixtureDefs = buildFixtureDefs(components, taskType, storyType, adrUrl);
  const { fixtureByKey, spacerKeys } = await ensureDemoIssues(
    fixtureDefs,
    taskType
  );

  const blockingIssue = fixtureByKey.get('PROJ-100');
  const targetIssue = fixtureByKey.get('PROJ-101');
  const safeIssue = fixtureByKey.get('PROJ-103');
  const completedBlocker = fixtureByKey.get('PROJ-104');
  const authContractIssue = fixtureByKey.get('PROJ-108');
  if (
    !blockingIssue ||
    !targetIssue ||
    !safeIssue ||
    !completedBlocker ||
    !authContractIssue
  ) {
    throw new Error('Demo fixtures were not all created; cannot finish linking');
  }

  await transitionIfPossible(blockingIssue.key, 'In Progress');
  await transitionIfPossible(completedBlocker.key, 'Done');
  await transitionIfPossible(fixtureByKey.get('PROJ-107').key, 'Done');
  await transitionIfPossible(authContractIssue.key, 'In Progress');

  await ensureBlocksLink(blockingIssue, targetIssue);
  await ensureBlocksLink(completedBlocker, targetIssue);
  await ensureSignOffComment(
    targetIssue.key,
    myself.accountId,
    'Checkout Core owner records sign-off for this gate evaluation.'
  );
  await ensureSignOffComment(
    safeIssue.key,
    myself.accountId,
    'Catalog Service owner approves shipping v1.8.'
  );
  await ensureSignOffComment(
    authContractIssue.key,
    myself.accountId,
    'Auth Service owner signs off the token contract review.'
  );

  const cleanup = await cleanupSpacerIssues(spacerKeys);
  if (cleanup.remaining > 0) {
    console.warn(
      `Spacer cleanup incomplete: ${cleanup.remaining} temporary issue(s) labeled ${SPACER_LABEL} remain in ${PROJECT_KEY}.`
    );
  } else if (spacerKeys.length > 0) {
    console.log(
      `Cleaned up ${cleanup.deleted} temporary spacer issue(s) from ${PROJECT_KEY}.`
    );
  }

  console.log('\n=== Demo Data Seeded ===');
  console.log(`Confluence Space: ${SPACE_KEY} (${BASE_URL}/wiki/spaces/${SPACE_KEY})`);
  console.log(`Confluence ADR: ${adrUrl}`);
  console.log(`Jira Project: ${PROJECT_KEY}`);
  console.log(
    `Blocking Issue: ${blockingIssue.key} - Migrate Auth Token Signing Key`
  );
  console.log(
    `P1 Incident: ${fixtureByKey.get('PROJ-99').key} - P1 Checkout Latency & Timeout Incident`
  );
  console.log(
    `P2 Incident: ${fixtureByKey.get('PROJ-105').key} - P2 Merchant Dashboard Rendering Regression`
  );
  console.log(
    `Blocked Target: ${targetIssue.key} - Ship Checkout Service v2.4 to Production`
  );
  console.log(
    `Review Target: ${fixtureByKey.get('PROJ-102').key} - Update Merchant Dashboard for v2.4 Release`
  );
  console.log(
    `Safe Target: ${safeIssue.key} - Ship Catalog Service v1.8 to Production`
  );
  console.log(`Link: ${blockingIssue.key} Blocks ${targetIssue.key}`);
  console.log(`Completed blocker: ${completedBlocker.key} (Done)`);
  console.log(`Mock fixture keys ready: PROJ-99 through PROJ-108`);

  if (process.argv.includes('--switch-live')) {
    console.log('\n=== Switch to Live Mode ===');
    console.log('forge variables set -e development SHIPGUARD_USE_MOCK_GRAPH false');
    console.log('forge deploy -e development');
  }
}

main().catch((err) => {
  console.error('Seeder failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
