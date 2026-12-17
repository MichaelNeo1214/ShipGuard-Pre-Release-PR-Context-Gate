/**
 * ShipGuard Demo Data Seeder
 * Populates realistic cross-product Teamwork Graph data on the Atlassian site.
 *
 * Required environment variables:
 *   ATLASSIAN_SITE      - https://<subdomain>.atlassian.net
 *   ATLASSIAN_EMAIL     - Atlassian account email
 *   ATLASSIAN_API_TOKEN - Atlassian API token
 *
 * Optional flag:
 *   --switch-live       - Print the command to switch ShipGuard to live mode
 */

const BASE_URL = process.env.ATLASSIAN_SITE;
const EMAIL = process.env.ATLASSIAN_EMAIL;
const API_TOKEN = process.env.ATLASSIAN_API_TOKEN;

if (!BASE_URL || !EMAIL || !API_TOKEN) {
  console.error('Missing required env vars: ATLASSIAN_SITE, ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN');
  process.exit(1);
}

const BASIC_AUTH = Buffer.from(`${EMAIL}:${API_TOKEN}`).toString('base64');

async function fetchAtlassian(path, options = {}) {
  const url = `${BASE_URL}${path}`;
  const response = await fetch(url, {
    headers: {
      'Authorization': `Basic ${BASIC_AUTH}`,
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      ...options.headers,
    },
    ...options,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`API error ${response.status} for ${path}: ${text}`);
  }
  return response.json();
}

/* ======================================================================== */
/* Step 1: Create Confluence Space ARCH                                     */
/* ======================================================================== */

async function createConfluenceSpace() {
  try {
    const existing = await fetchAtlassian('/wiki/rest/api/space/ARCH');
    console.log(`Confluence space ARCH already exists (key: ${existing.key})`);
    return existing;
  } catch (err) {
    if (err instanceof Error && err.message.includes('404')) {
      const space = await fetchAtlassian('/wiki/rest/api/space', {
        method: 'POST',
        body: JSON.stringify({
          key: 'ARCH',
          name: 'Architecture',
          description: {
            type: 'doc',
            version: 1,
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Architecture Decision Records and runbooks for ShipGuard demo.' }],
              },
            ],
          },
        }),
      });
      console.log(`Confluence space ARCH created (key: ${space.key})`);
      return space;
    }
    throw err;
  }
}

/* ======================================================================== */
/* Step 2: Create Confluence ADR page                                       */
/* ======================================================================== */

async function createConfluenceADR(spaceKey) {
  const title = 'ADR-014: Checkout Service Tokenization';
  const body = `
<h2>Architecture Decision Record - ADR-014</h2>
<p><strong>Title:</strong> Checkout Service Tokenization</p>
<p><strong>Status:</strong> Accepted</p>
<p><strong>Date:</strong> 2026-11-01</p>
<h3>Context</h3>
<p>The checkout service needs to tokenize payment credentials to reduce PCI DSS scope.</p>
<h3>Decision</h3>
<p>Use Stripe Payment Elements with client-side tokenization. All sensitive card data is handled by Stripe, never touching our servers.</p>
<h3>Consequences</h3>
<p>Positive: Reduced compliance scope, improved security.</p>
<p>Negative: Dependency on Stripe SDK, vendor lock-in.</p>
`.trim();

  // Check if page already exists
  try {
    const search = await fetchAtlassian(`/wiki/rest/api/content/search?cql=space=${spaceKey} AND title="${encodeURIComponent(title)}"`);
    if (search.results && search.results.length > 0) {
      const page = search.results[0];
      console.log(`Confluence ADR page already exists (id: ${page.id})`);
      return page;
    }
  } catch {
    // Search may fail if no pages exist yet, continue to create
  }

  // Get space ID first (space key alone isn't enough for parent ID)
  const space = await fetchAtlassian(`/wiki/rest/api/space/${spaceKey}`);

  const page = await fetchAtlassian('/wiki/rest/api/content', {
    method: 'POST',
    body: JSON.stringify({
      type: 'page',
      title,
      space: { id: space.id },
      body: {
        storage: {
          value: body,
          representation: 'storage',
        },
      },
    }),
  });

  const pageUrl = `${BASE_URL}/wiki/spaces/${spaceKey}/pages/${page.id}`;
  console.log(`Confluence ADR page created: "${title}" (id: ${page.id}, url: ${pageUrl})`);
  return { ...page, _links: { base: BASE_URL, webui: `/wiki/spaces/${spaceKey}/pages/${page.id}` } };
}

/* ======================================================================== */
/* Step 3: Create Jira project PROJ                                         */
/* ======================================================================== */

async function createJiraProject() {
  try {
    const project = await fetchAtlassian('/rest/api/3/project/PROJ');
    console.log(`Jira project PROJ already exists (id: ${project.id})`);
    return project;
  } catch (err) {
    if (err instanceof Error && err.message.includes('404')) {
      const project = await fetchAtlassian('/rest/api/3/project', {
        method: 'POST',
        body: JSON.stringify({
          key: 'PROJ',
          name: 'ShipGuard Demo Project',
          projectTypeKey: 'software',
          leadAccountId: EMAIL,
        }),
      });
      console.log(`Jira project PROJ created (id: ${project.id})`);
      return project;
    }
    throw err;
  }
}

/* ======================================================================== */
/* Step 4: Create Jira issues                                               */
/* ======================================================================== */

async function createJiraIssue(fields) {
  const issue = await fetchAtlassian('/rest/api/3/issue', {
    method: 'POST',
    body: JSON.stringify({ fields }),
  });
  console.log(`Jira issue created: ${issue.key} - ${fields.summary}`);
  return issue;
}

function linkIssues(issueId, linkType, destinationIssueId) {
  return fetchAtlassian(`/rest/api/3/issueLink`, {
    method: 'POST',
    body: JSON.stringify({
      type: { name: linkType },
      inwardIssue: { id: issueId },
      outwardIssue: { id: destinationIssueId },
      comment: {
        body: {
          type: 'doc',
          version: 1,
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Linked by ShipGuard demo seeder' }] }],
        },
      },
    }),
  });
}

/* ======================================================================== */
/* Main                                                                     */
/* ======================================================================== */

async function main() {
  console.log('=== ShipGuard Demo Data Seeder ===\n');

  // 1. Confluence Space
  const space = await createConfluenceSpace();

  // 2. Confluence ADR Page
  const adrPage = await createConfluenceADR(space.key);
  const adrUrl = `${BASE_URL}/wiki/spaces/${space.key}/pages/${adrPage.id}`;

  // 3. Jira Project
  const project = await createJiraProject();

  // 4. Upstream blocking issue (PROJ-100)
  const blockingIssue = await createJiraIssue({
    project: { key: 'PROJ' },
    summary: 'Migrate Auth Token Signing Key',
    issuetype: { name: 'Task' },
    description: {
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Rotate and migrate the JWT signing key used by the auth service. This blocks the checkout service release.' }] }],
    },
  });

  // Set status to In Progress by transitioning
  try {
    await fetchAtlassian(`/rest/api/3/issue/${blockingIssue.id}/transitions`, {
      method: 'POST',
      body: JSON.stringify({ transition: { id: '31' } }), // Common "In Progress" transition ID
    });
  } catch {
    // Transition may fail if workflow doesn't have that ID; ignore
  }

  // 5. Recent P1 incident (PROJ-99)
  const incidentIssue = await createJiraIssue({
    project: { key: 'PROJ' },
    summary: 'P1 Checkout Latency & Timeout Incident',
    issuetype: { name: 'Incident' },
    labels: ['severity-p1', 'component-checkout-core'],
    description: {
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'P1 incident: checkout service experiencing high latency and timeouts. Root cause: connection pool exhaustion.' }] }],
    },
  });

  // 6. Target release candidate issue (PROJ-101) blocked by PROJ-100, referencing ADR
  const targetIssue = await createJiraIssue({
    project: { key: 'PROJ' },
    summary: 'Ship Checkout Service v2.4 to Production',
    issuetype: { name: 'Story' },
    labels: ['component-checkout-core'],
    description: {
      type: 'doc',
      version: 1,
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Release checkout service v2.4 to production. Depends on PROJ-100 (auth token key migration).' }] },
        { type: 'paragraph', content: [{ type: 'text', text: `Architecture Decision Record: ${adrUrl}` }] },
      ],
    },
  });

  // Link target issue as blocked by PROJ-100
  await linkIssues(blockingIssue.id, 'Blocks', targetIssue.id);
  console.log(`Linked ${blockingIssue.key} as blocking ${targetIssue.key}`);

  console.log('\n=== Demo Data Seeded ===');
  console.log(`Confluence Space: ARCH (${BASE_URL}/wiki/spaces/ARCH)`);
  console.log(`Confluence ADR: ${adrUrl}`);
  console.log(`Jira Project: PROJ`);
  console.log(`Blocking Issue: ${blockingIssue.key} - Migrate Auth Token Signing Key`);
  console.log(`P1 Incident: ${incidentIssue.key} - P1 Checkout Latency & Timeout Incident`);
  console.log(`Target Issue: ${targetIssue.key} - Ship Checkout Service v2.4 to Production`);
  console.log(`\nLink: ${blockingIssue.key} Blocks ${targetIssue.key}`);

  if (process.argv.includes('--switch-live')) {
    console.log('\n=== Switch to Live Mode ===');
    console.log(`forge variables set -e development SHIPGUARD_USE_MOCK_GRAPH false`);
    console.log(`forge deploy -e development`);
  }
}

main().catch((err) => {
  console.error('Seeder failed:', err);
  process.exit(1);
});
