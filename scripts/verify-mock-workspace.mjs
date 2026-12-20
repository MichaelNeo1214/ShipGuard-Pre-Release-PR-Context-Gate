/**
 * Offline verification for the deterministic mock workspace fixture.
 *
 * Run after `npm run build` with SHIPGUARD_USE_MOCK_GRAPH=true:
 *   node scripts/verify-mock-workspace.mjs
 *
 * It asserts:
 * - 21 linked demo entities are exposed to the gate analysis.
 * - PROJ-101 remains 20/100 BLOCKED; PROJ-102 is 55/100 REVIEW_REQUIRED;
 *   PROJ-103 is 100/100 SAFE_TO_SHIP.
 * - The four-check PASS/FAIL/UNAVAILABLE matrix, warnings, and deterministic
 *   sanitized PR summary are present and consistent with the score.
 */

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { getTeamworkGraphContext } = require('../dist/services/teamworkGraph');
const { scoreRisk } = require('../dist/services/riskScorer');

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function checkStatusMap(analysis) {
  return Object.fromEntries(
    analysis.gateChecks.map((check) => [check.id, check.status])
  );
}

async function main() {
  if (process.env.SHIPGUARD_USE_MOCK_GRAPH !== 'true') {
    throw new Error('Set SHIPGUARD_USE_MOCK_GRAPH=true before running this check');
  }

  const graph101 = await getTeamworkGraphContext('PROJ-101');
  const analysis101 = scoreRisk(graph101);
  const analysis101Repeat = scoreRisk(
    await getTeamworkGraphContext('PROJ-101')
  );

  const entities = analysis101.evidence.workspaceEntities ?? [];
  assert(
    entities.length === 21,
    `Expected 21 workspace entities, got ${entities.length}`
  );

  const kinds = new Set(entities.map((entity) => entity.kind));
  for (const kind of ['jira_issue', 'confluence_page', 'component_owner']) {
    assert(kinds.has(kind), `Missing workspace entity kind: ${kind}`);
  }

  assert(
    analysis101.score === 20 && analysis101.tier === 'BLOCKED',
    `Expected PROJ-101 score 20 / BLOCKED, got ${analysis101.score} / ${analysis101.tier}`
  );
  assert(
    analysis101.source === 'mock' && graph101.source === 'mock',
    'Expected mock data source'
  );
  assert(
    analysis101.gateChecks.length === 4,
    `Expected 4 gate checks, got ${analysis101.gateChecks.length}`
  );
  const statuses101 = checkStatusMap(analysis101);
  assert(
    statuses101.blockers === 'FAIL' &&
      statuses101.adrFreshness === 'FAIL' &&
      statuses101.incidentHistory === 'FAIL' &&
      statuses101.ownerSignOff === 'PASS',
    `Unexpected PROJ-101 gate matrix: ${JSON.stringify(statuses101)}`
  );
  assert(
    analysis101.warnings.some((warning) => warning.startsWith('MOCK DEMO')),
    'Expected explicit MOCK DEMO warning'
  );
  assert(
    analysis101.prSummaryMarkdown === analysis101Repeat.prSummaryMarkdown,
    'PR summary must be deterministic for identical gate input'
  );
  assert(
    analysis101.prSummaryMarkdown.includes('**Verdict:** BLOCKED') &&
      analysis101.prSummaryMarkdown.includes('**Source:** MOCK DEMO') &&
      analysis101.prSummaryMarkdown.includes('| Owner sign-off | **PASS** |'),
    'PR summary is missing verdict, source, or matrix rows'
  );

  const activeBlockers = analysis101.evidence.blockers.filter(
    (blocker) => blocker.issue.statusCategory !== 'Done'
  );
  assert(
    activeBlockers.length === 1 && activeBlockers[0].issue.key === 'PROJ-100',
    'Expected one active upstream blocker: PROJ-100'
  );
  assert(
    analysis101.evidence.blockers.length === 2,
    'Expected PROJ-100 plus a Done blocker in evidence'
  );
  assert(
    analysis101.evidence.staleAdrs.length === 1 &&
      analysis101.evidence.staleAdrs[0].page.pageId === '123456789',
    'Expected exactly stale ADR-014 for PROJ-101'
  );
  assert(
    analysis101.evidence.incidents.length === 1 &&
      analysis101.evidence.incidents[0].key === 'PROJ-99',
    'Only PROJ-99 (P1 checkout-core) should be gate evidence for PROJ-101'
  );
  const graph102 = await getTeamworkGraphContext('PROJ-102');
  assert(
    graph102.recentIncidents.some((incident) => incident.key === 'PROJ-105'),
    'PROJ-105 P2 merchant-ui fixture should appear for PROJ-102 context'
  );
  assert(
    analysis101.evidence.owners.length === 1 &&
      (analysis101.evidence.owners[0].signedOffFor ?? []).includes('PROJ-101'),
    'Expected Sarah Chen signed off for PROJ-101'
  );

  const analysis102 = scoreRisk(graph102);
  assert(
    analysis102.score === 55 && analysis102.tier === 'REVIEW_REQUIRED',
    `Expected PROJ-102 score 55 / REVIEW_REQUIRED, got ${analysis102.score} / ${analysis102.tier}`
  );
  const statuses102 = checkStatusMap(analysis102);
  assert(
    statuses102.blockers === 'PASS' &&
      statuses102.adrFreshness === 'PASS' &&
      statuses102.incidentHistory === 'FAIL' &&
      statuses102.ownerSignOff === 'FAIL',
    `Unexpected PROJ-102 gate matrix: ${JSON.stringify(statuses102)}`
  );
  assert(
    analysis102.breakdown.signals
      .map((signal) => signal.signal)
      .join(',') === 'RECENT_COMPONENT_INCIDENT,MISSING_OWNER_SIGN_OFF',
    'Unexpected PROJ-102 risk signals'
  );

  const analysis103 = scoreRisk(await getTeamworkGraphContext('PROJ-103'));
  assert(
    analysis103.score === 100 && analysis103.tier === 'SAFE_TO_SHIP',
    `Expected PROJ-103 score 100 / SAFE_TO_SHIP, got ${analysis103.score} / ${analysis103.tier}`
  );
  assert(
    analysis103.gateChecks.every((check) => check.status === 'PASS'),
    'PROJ-103 should pass all four gate checks'
  );
  assert(
    analysis103.breakdown.signals.length === 0 &&
      analysis103.mitigations.length === 0,
    'PROJ-103 should have no risk signals or mitigations'
  );

  console.log(
    `Mock workspace OK: ${entities.length} entities; PROJ-101 ${analysis101.score}/${analysis101.tier}; PROJ-102 ${analysis102.score}/${analysis102.tier}; PROJ-103 ${analysis103.score}/${analysis103.tier}`
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
