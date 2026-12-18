/**
 * Offline verification for the deterministic mock workspace fixture.
 *
 * Run after `npm run build` with SHIPGUARD_USE_MOCK_GRAPH=true:
 *   node scripts/verify-mock-workspace.mjs
 *
 * It asserts:
 * - 15-20 linked demo entities are exposed to the gate analysis.
 * - The scripted PROJ-101 demo remains 20/100 and BLOCKED.
 * - Expected blocker, ADR, incident, and owner evidence is present.
 */

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { getTeamworkGraphContext } = require('../dist/services/teamworkGraph');
const { scoreRisk } = require('../dist/services/riskScorer');

async function main() {
  if (process.env.SHIPGUARD_USE_MOCK_GRAPH !== 'true') {
    throw new Error('Set SHIPGUARD_USE_MOCK_GRAPH=true before running this check');
  }

  const graph = await getTeamworkGraphContext('PROJ-101');
  const analysis = scoreRisk(graph);

  const entities = analysis.evidence.workspaceEntities ?? [];
  if (entities.length < 15 || entities.length > 20) {
    throw new Error(`Expected 15-20 workspace entities, got ${entities.length}`);
  }

  const kinds = new Set(entities.map((entity) => entity.kind));
  for (const kind of ['jira_issue', 'confluence_page', 'component_owner']) {
    if (!kinds.has(kind)) {
      throw new Error(`Missing workspace entity kind: ${kind}`);
    }
  }

  if (analysis.score !== 20 || analysis.tier !== 'BLOCKED') {
    throw new Error(`Expected PROJ-101 score 20 / BLOCKED, got ${analysis.score} / ${analysis.tier}`);
  }

  const activeBlockers = analysis.evidence.blockers.filter(
    (blocker) => blocker.issue.statusCategory !== 'Done'
  );
  if (activeBlockers.length !== 1 || activeBlockers[0].issue.key !== 'PROJ-100') {
    throw new Error('Expected one active upstream blocker: PROJ-100');
  }

  if (analysis.evidence.blockers.length !== 2) {
    throw new Error('Expected PROJ-100 plus a Done blocker in evidence');
  }

  if (analysis.evidence.staleAdrs.length !== 1) {
    throw new Error('Expected exactly one stale ADR for PROJ-101');
  }

  const incidentKeys = analysis.evidence.incidents.map((incident) => incident.key);
  for (const key of ['PROJ-99', 'PROJ-105', 'PROJ-106']) {
    if (!incidentKeys.includes(key)) {
      throw new Error(`Missing incident fixture: ${key}`);
    }
  }

  if (analysis.evidence.owners.length !== 1) {
    throw new Error('Expected one checkout-core component owner');
  }

  console.log(
    `Mock workspace OK: ${entities.length} entities, PROJ-101 ${analysis.score}/100 ${analysis.tier}`
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
