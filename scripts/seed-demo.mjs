/**
 * ShipGuard Demo Data Seeder
 * Populates realistic cross-product context on a Jira + Confluence site.
 *
 * Required environment variables:
 *   ATLASSIAN_SITE      - https://<subdomain>.atlassian.net
 *   ATLASSIAN_EMAIL     - Atlassian account email
 *   ATLASSIAN_API_TOKEN - Atlassian API token
 *
 * Optional flag:
 *   --switch-live       - Print the commands to switch ShipGuard to live mode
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
const EMAIL = process.env.ATLASSIAN_EMAIL || '';
const API_TOKEN = process.env.ATLASSIAN_API_TOKEN || '';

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

const BASIC_AUTH = Buffer.from(`${EMAIL}:${API_TOKEN}`).toString('base64');

const SPACE_KEY = 'ARCH';
const PROJECT_KEY = 'PROJ';
const ADR_TITLE = 'ADR-014: Checkout Service Tokenization';
const OWNER_SIGN_OFF_MARKER = 'ShipGuard sign-off';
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
];

function escapeQueryLiteral(value) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

async function fetchAtlassian(path, options = {}) {
  if (typeof path !== 'string' || !path.startsWith('/')) {
    throw new Error('Invalid API path');
  }
  const url = `${BASE_URL}${path}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Basic ${BASIC_AUTH}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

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
    const error = new Error(
      `API error ${response.status} for ${path}: ${detail}`
    );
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
/* Step 3: Jira project, component, issue types                             */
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
      leadAccountId: accountId,
    }),
  });
  console.log(`Jira project ${project.key} created (id: ${project.id})`);
  return project;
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
/* Step 4: Idempotent Jira issue creation and linking                       */
/* ======================================================================== */

async function findIssueBySummary(summary) {
  const jql = `project = ${PROJECT_KEY} AND summary ~ "${escapeQueryLiteral(summary)}"`;
  const data = await fetchAtlassian(
    `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=summary&maxResults=10`
  );
  return (data.issues || []).find((issue) => issue.fields.summary === summary);
}

async function ensureJiraIssue(fields) {
  const existing = await findIssueBySummary(fields.summary);
  if (existing) {
    console.log(`Jira issue already exists: ${existing.key} - ${fields.summary}`);
    return existing;
  }
  const issue = await fetchAtlassian('/rest/api/3/issue', {
    method: 'POST',
    body: JSON.stringify({ fields }),
  });
  console.log(`Jira issue created: ${issue.key} - ${fields.summary}`);
  return issue;
}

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

  const componentFields = (name) =>
    components[name] ? { components: [{ id: components[name].id }] } : {};

  const blockingIssue = await ensureJiraIssue({
    project: { key: PROJECT_KEY },
    summary: 'Migrate Auth Token Signing Key',
    issuetype: { id: taskType.id },
    labels: ['shipguard-blocker'],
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
              text: 'Rotate and migrate the JWT signing key used by the checkout service. This blocks the checkout service release.',
            },
          ],
        },
      ],
    },
  });
  await transitionIfPossible(blockingIssue.key, 'In Progress');

  const incidentIssue = await ensureJiraIssue({
    project: { key: PROJECT_KEY },
    summary: 'P1 Checkout Latency & Timeout Incident',
    issuetype: { id: taskType.id },
    labels: ['shipguard-incident', 'severity-p1', 'component-checkout-core'],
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
              text: 'P1 incident: checkout service experienced high latency and timeouts. Root cause: connection pool exhaustion.',
            },
          ],
        },
      ],
    },
  });

  const merchantIncidentIssue = await ensureJiraIssue({
    project: { key: PROJECT_KEY },
    summary: 'P2 Merchant Dashboard Rendering Regression',
    issuetype: { id: taskType.id },
    labels: ['shipguard-incident', 'severity-p2', 'component-merchant-ui'],
    ...componentFields('merchant-ui'),
    description: {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'P2 incident: merchant dashboard rendered stale balances after the previous deployment.',
            },
          ],
        },
      ],
    },
  });

  const targetIssue = await ensureJiraIssue({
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
  });

  const reviewIssue = await ensureJiraIssue({
    project: { key: PROJECT_KEY },
    summary: 'Update Merchant Dashboard for v2.4 Release',
    issuetype: { id: storyType.id },
    labels: ['shipguard-release'],
    ...componentFields('merchant-ui'),
    description: {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Release merchant dashboard updates for v2.4. The linked P2 rendering incident and missing owner sign-off require review.',
            },
          ],
        },
      ],
    },
  });

  const safeIssue = await ensureJiraIssue({
    project: { key: PROJECT_KEY },
    summary: 'Ship Catalog Service v1.8 to Production',
    issuetype: { id: storyType.id },
    labels: ['shipguard-release'],
    ...componentFields('catalog-service'),
    description: {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Release catalog service v1.8 to production after owner sign-off and clean incident and ADR checks.',
            },
          ],
        },
      ],
    },
  });

  await ensureBlocksLink(blockingIssue, targetIssue);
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

  console.log('\n=== Demo Data Seeded ===');
  console.log(`Confluence Space: ${SPACE_KEY} (${BASE_URL}/wiki/spaces/${SPACE_KEY})`);
  console.log(`Confluence ADR: ${adrUrl}`);
  console.log(`Jira Project: ${PROJECT_KEY}`);
  console.log(`Blocking Issue: ${blockingIssue.key} - Migrate Auth Token Signing Key`);
  console.log(
    `P1 Incident: ${incidentIssue.key} - P1 Checkout Latency & Timeout Incident`
  );
  console.log(
    `P2 Incident: ${merchantIncidentIssue.key} - P2 Merchant Dashboard Rendering Regression`
  );
  console.log(
    `Blocked Target: ${targetIssue.key} - Ship Checkout Service v2.4 to Production`
  );
  console.log(
    `Review Target: ${reviewIssue.key} - Update Merchant Dashboard for v2.4 Release`
  );
  console.log(
    `Safe Target: ${safeIssue.key} - Ship Catalog Service v1.8 to Production`
  );
  console.log(`Link: ${blockingIssue.key} Blocks ${targetIssue.key}`);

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
