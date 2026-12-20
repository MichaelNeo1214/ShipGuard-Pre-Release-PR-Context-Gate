import {
  TeamworkGraphContext,
  GateAnalysisResult,
  GateCheck,
  GateCheckId,
  RiskTier,
  RiskScoreBreakdown,
  SignalScore,
  MitigationStep,
  BlockingIssue,
  ContextDriftSignal,
  IncidentTicket,
  ComponentOwner,
} from '../types/shipguard';
import {
  RISK_WEIGHTS,
  SCORE_SAFE_TO_SHIP_MIN,
  SCORE_REVIEW_REQUIRED_MIN,
  MAX_CONFIDENCE_SCORE,
  MIN_CONFIDENCE_SCORE,
} from '../config/constants';
import { buildPrSummaryMarkdown } from './prSummary';

/* ======================================================================== */
/* Shared evidence helpers                                                  */
/* ======================================================================== */

function activeBlockers(blockers: BlockingIssue[]): BlockingIssue[] {
  return blockers
    .filter((blocker) => blocker.issue.statusCategory !== 'Done')
    .sort((a, b) => a.issue.key.localeCompare(b.issue.key));
}

function staleAdrs(drift: ContextDriftSignal[]): ContextDriftSignal[] {
  return drift
    .filter((signal) => signal.isStale)
    .sort((a, b) => a.page.pageId.localeCompare(b.page.pageId));
}

/**
 * Only P1/P2 incidents on a target component are gate-relevant. The evidence
 * list is filtered the same way so the panel never implies that an unrelated
 * P3 or another component's incident contributed to the score.
 */
function relevantIncidents(
  targetComponents: string[],
  incidents: IncidentTicket[]
): IncidentTicket[] {
  const componentSet = new Set(targetComponents);
  return incidents
    .filter(
      (incident) =>
        componentSet.has(incident.component) &&
        (incident.severity === 'P1' || incident.severity === 'P2')
    )
    .sort((a, b) => a.key.localeCompare(b.key));
}

function sortedOwners(owners: ComponentOwner[]): ComponentOwner[] {
  return [...owners].sort((a, b) => a.accountId.localeCompare(b.accountId));
}

function hasOwnerSignOff(
  owners: ComponentOwner[],
  targetIssueKey: string
): boolean {
  return owners.some((owner) =>
    (owner.signedOffFor ?? []).includes(targetIssueKey)
  );
}

/* ======================================================================== */
/* Signal computation                                                       */
/* ======================================================================== */

function computeActiveBlockerSignal(
  blockers: BlockingIssue[]
): SignalScore | null {
  const active = activeBlockers(blockers);
  if (active.length === 0) {
    return null;
  }
  return {
    signal: 'ACTIVE_BLOCKER',
    points: RISK_WEIGHTS.ACTIVE_BLOCKER * active.length,
    reason: `${active.length} unresolved blocking issue(s) detected`,
    evidence: active.map(
      (blocker) =>
        `${blocker.issue.key}: ${blocker.issue.summary} [${blocker.direction} - ${blocker.issue.status}]`
    ),
  };
}

function computeStaleAdrSignal(
  drift: ContextDriftSignal[]
): SignalScore | null {
  const stale = staleAdrs(drift);
  if (stale.length === 0) {
    return null;
  }
  return {
    signal: 'STALE_ADR',
    points: RISK_WEIGHTS.STALE_ADR * stale.length,
    reason: `${stale.length} stale Architecture Decision Record(s) detected (context drift)`,
    evidence: stale.map(
      (signal) =>
        `${signal.page.pageId} (${signal.page.title}): ${signal.driftDays} days since last update vs ticket created`
    ),
  };
}

function computeRecentIncidentSignal(
  targetComponents: string[],
  incidents: IncidentTicket[]
): SignalScore | null {
  const recent = relevantIncidents(targetComponents, incidents);
  if (recent.length === 0) {
    return null;
  }
  return {
    signal: 'RECENT_COMPONENT_INCIDENT',
    points: RISK_WEIGHTS.RECENT_COMPONENT_INCIDENT * recent.length,
    reason: `${recent.length} recent P1/P2 incident(s) on same component(s)`,
    evidence: recent.map(
      (incident) => `${incident.key}: ${incident.summary} (${incident.severity})`
    ),
  };
}

function computeMissingOwnerSignal(
  owners: ComponentOwner[],
  targetIssueKey: string
): SignalScore | null {
  if (owners.length > 0 && hasOwnerSignOff(owners, targetIssueKey)) {
    return null;
  }
  if (owners.length === 0) {
    return {
      signal: 'MISSING_OWNER_SIGN_OFF',
      points: RISK_WEIGHTS.MISSING_OWNER_SIGN_OFF,
      reason: 'No component owner assigned for sign-off',
      evidence: [`Issue ${targetIssueKey} has no assigned component owner`],
    };
  }
  return {
    signal: 'MISSING_OWNER_SIGN_OFF',
    points: RISK_WEIGHTS.MISSING_OWNER_SIGN_OFF,
    reason: 'No verified component-owner sign-off recorded',
    evidence: sortedOwners(owners).map(
      (owner) =>
        `${owner.displayName} (${owner.accountId}) owns ${owner.components.join(', ')} but has no ShipGuard sign-off on ${targetIssueKey}`
    ),
  };
}

/* ======================================================================== */
/* Four-check gate matrix                                                   */
/* ======================================================================== */

function check(
  id: GateCheckId,
  label: string,
  status: GateCheck['status'],
  detail: string,
  evidence: string[]
): GateCheck {
  return { id, label, status, detail, evidence };
}

function buildGateChecks(
  context: TeamworkGraphContext,
  unavailable: ReadonlySet<GateCheckId>
): GateCheck[] {
  const target = context.targetIssue;
  const active = activeBlockers(context.blockers);
  const stale = staleAdrs(context.contextDrift);
  const incidents = relevantIncidents(
    target.components,
    context.recentIncidents
  );
  const owners = sortedOwners(context.componentOwners);
  const signedOff = hasOwnerSignOff(owners, target.key);

  const blockerCheck = unavailable.has('blockers')
    ? check(
        'blockers',
        'Blocking issues',
        'UNAVAILABLE',
        'Blocker context could not be read for this request.',
        []
      )
    : active.length > 0
      ? check(
          'blockers',
          'Blocking issues',
          'FAIL',
          `${active.length} active blocker(s): ${active
            .map((blocker) => blocker.issue.key)
            .join(', ')}`,
          active.map(
            (blocker) =>
              `${blocker.issue.key}: ${blocker.issue.summary} [${blocker.issue.status}]`
          )
        )
      : check(
          'blockers',
          'Blocking issues',
          'PASS',
          'No unresolved blocking issues.',
          []
        );

  const adrCheck = unavailable.has('adrFreshness')
    ? check(
        'adrFreshness',
        'ADR freshness',
        'UNAVAILABLE',
        'Confluence context could not be read; ADR freshness is unknown.',
        []
      )
    : stale.length > 0
      ? check(
          'adrFreshness',
          'ADR freshness',
          'FAIL',
          `${stale.length} stale linked ADR(s) detected.`,
          stale.map(
            (signal) =>
              `${signal.page.pageId} (${signal.page.title}): ${signal.driftDays} drift days`
          )
        )
      : check(
          'adrFreshness',
          'ADR freshness',
          'PASS',
          'No stale linked ADRs.',
          []
        );

  const incidentCheck = unavailable.has('incidentHistory')
    ? check(
        'incidentHistory',
        'Incident history',
        'UNAVAILABLE',
        'Incident context could not be read for this request.',
        []
      )
    : incidents.length > 0
      ? check(
          'incidentHistory',
          'Incident history',
          'FAIL',
          `${incidents.length} recent P1/P2 incident(s) on target component(s).`,
          incidents.map(
            (incident) =>
              `${incident.key}: ${incident.summary} (${incident.severity}, ${incident.component})`
          )
        )
      : check(
          'incidentHistory',
          'Incident history',
          'PASS',
          'No recent P1/P2 incidents on target components.',
          []
        );

  let ownerCheck: GateCheck;
  if (unavailable.has('ownerSignOff')) {
    ownerCheck = check(
      'ownerSignOff',
      'Owner sign-off',
      'UNAVAILABLE',
      'Owner sign-off data could not be read for this request.',
      []
    );
  } else if (owners.length === 0) {
    ownerCheck = check(
      'ownerSignOff',
      'Owner sign-off',
      'FAIL',
      `No component owner is assigned for ${target.components.join(', ') || 'the target issue'}.`,
      [`Issue ${target.key} has no assigned component owner`]
    );
  } else if (signedOff) {
    const signer = owners.find((owner) =>
      (owner.signedOffFor ?? []).includes(target.key)
    );
    ownerCheck = check(
      'ownerSignOff',
      'Owner sign-off',
      'PASS',
      `Sign-off verified for ${signer?.displayName ?? 'the component owner'}.`,
      owners.map(
        (owner) =>
          `${owner.displayName} (${owner.accountId}): ${
            (owner.signedOffFor ?? []).includes(target.key)
              ? 'signed off'
              : 'no sign-off'
          }`
      )
    );
  } else {
    ownerCheck = check(
      'ownerSignOff',
      'Owner sign-off',
      'FAIL',
      `No verified sign-off from ${owners
        .map((owner) => owner.displayName)
        .join(', ')}.`,
      owners.map(
        (owner) =>
          `${owner.displayName} (${owner.accountId}) owns ${owner.components.join(', ')}; add an owner-authored Jira comment containing "ShipGuard sign-off".`
      )
    );
  }

  return [blockerCheck, adrCheck, incidentCheck, ownerCheck];
}

/* ======================================================================== */
/* Mitigation generation                                                    */
/* ======================================================================== */

function generateBlockerMitigations(active: BlockingIssue[]): MitigationStep[] {
  return active.map((blocker) => ({
    step: `Resolve or close blocking issue ${blocker.issue.key} before shipping`,
    ownerAccountId: blocker.issue.assigneeAccountId ?? 'unassigned',
    jiraKey: blocker.issue.key,
    citation: `Jira ${blocker.issue.key}: ${blocker.issue.summary} (${blocker.issue.status})`,
  }));
}

function generateStaleAdrMitigations(
  stale: ContextDriftSignal[]
): MitigationStep[] {
  return stale.map((signal) => ({
    step: `Review and update stale ADR ${signal.page.pageId} to align with current implementation`,
    ownerAccountId: 'unassigned',
    confluencePageId: signal.page.pageId,
    citation: `Confluence ${signal.page.pageId}: ${signal.page.title} (${signal.driftDays} days stale)`,
  }));
}

function generateIncidentMitigations(
  targetComponents: string[],
  incidents: IncidentTicket[]
): MitigationStep[] {
  return relevantIncidents(targetComponents, incidents).map((incident) => ({
    step: `Review incident postmortem for ${incident.key} and verify root cause is addressed`,
    ownerAccountId: 'unassigned',
    jiraKey: incident.key,
    citation: `Jira ${incident.key}: ${incident.summary} (${incident.severity}, ${incident.component})`,
  }));
}

function generateOwnerMitigation(
  targetComponents: string[],
  owners: ComponentOwner[],
  targetIssueKey: string
): MitigationStep[] {
  if (owners.length === 0) {
    return [
      {
        step: `Assign a component owner for components ${targetComponents.join(', ') || targetIssueKey} and obtain sign-off`,
        ownerAccountId: 'unassigned',
        jiraKey: targetIssueKey,
        citation: `Jira ${targetIssueKey}: no component owner assigned`,
      },
    ];
  }
  if (hasOwnerSignOff(owners, targetIssueKey)) {
    return [];
  }
  return sortedOwners(owners).map((owner) => ({
    step: `Obtain explicit sign-off from component owner ${owner.displayName}`,
    ownerAccountId: owner.accountId,
    jiraKey: targetIssueKey,
    citation: `Component owner ${owner.accountId} (${owner.displayName}) for components ${owner.components.join(', ')}`,
  }));
}

/* ======================================================================== */
/* Public entry point                                                       */
/* ======================================================================== */

export function scoreRisk(context: TeamworkGraphContext): GateAnalysisResult {
  const baseScore = MAX_CONFIDENCE_SCORE;
  const unavailable = new Set<GateCheckId>(context.unavailableChecks ?? []);
  const signals: SignalScore[] = [];

  const blockerSignal = unavailable.has('blockers')
    ? null
    : computeActiveBlockerSignal(context.blockers);
  if (blockerSignal) signals.push(blockerSignal);

  const adrSignal = unavailable.has('adrFreshness')
    ? null
    : computeStaleAdrSignal(context.contextDrift);
  if (adrSignal) signals.push(adrSignal);

  const incidentSignal = unavailable.has('incidentHistory')
    ? null
    : computeRecentIncidentSignal(
        context.targetIssue.components,
        context.recentIncidents
      );
  if (incidentSignal) signals.push(incidentSignal);

  const ownerSignal = unavailable.has('ownerSignOff')
    ? null
    : computeMissingOwnerSignal(
        context.componentOwners,
        context.targetIssue.key
      );
  if (ownerSignal) signals.push(ownerSignal);

  const totalDeduction = signals.reduce((sum, signal) => sum + signal.points, 0);
  const totalScore = Math.max(
    MIN_CONFIDENCE_SCORE,
    Math.min(MAX_CONFIDENCE_SCORE, baseScore + totalDeduction)
  );

  let tier: RiskTier;
  if (totalScore >= SCORE_SAFE_TO_SHIP_MIN) {
    tier = 'SAFE_TO_SHIP';
  } else if (totalScore >= SCORE_REVIEW_REQUIRED_MIN) {
    tier = 'REVIEW_REQUIRED';
  } else {
    tier = 'BLOCKED';
  }

  // Incomplete context can never certify a release. This is fail-safe: an
  // UNAVAILABLE check downgrades a would-be SAFE_TO_SHIP result to review.
  if (tier === 'SAFE_TO_SHIP' && unavailable.size > 0) {
    tier = 'REVIEW_REQUIRED';
  }

  const breakdown: RiskScoreBreakdown = {
    baseScore,
    totalScore,
    tier,
    signals,
  };

  const mitigations: MitigationStep[] = [];
  if (!unavailable.has('blockers')) {
    mitigations.push(...generateBlockerMitigations(activeBlockers(context.blockers)));
  }
  if (!unavailable.has('adrFreshness')) {
    mitigations.push(...generateStaleAdrMitigations(staleAdrs(context.contextDrift)));
  }
  if (!unavailable.has('incidentHistory')) {
    mitigations.push(
      ...generateIncidentMitigations(
        context.targetIssue.components,
        context.recentIncidents
      )
    );
  }
  if (!unavailable.has('ownerSignOff')) {
    mitigations.push(
      ...generateOwnerMitigation(
        context.targetIssue.components,
        context.componentOwners,
        context.targetIssue.key
      )
    );
  }

  const gateChecks = buildGateChecks(context, unavailable);
  const warnings = [...(context.warnings ?? [])];

  const analysisWithoutSummary: Omit<GateAnalysisResult, 'prSummaryMarkdown'> = {
    issueKey: context.targetIssue.key,
    score: totalScore,
    tier,
    breakdown,
    gateChecks,
    warnings,
    mitigations,
    evidence: {
      blockers: [...context.blockers].sort((a, b) =>
        a.issue.key.localeCompare(b.issue.key)
      ),
      staleAdrs: staleAdrs(context.contextDrift),
      incidents: relevantIncidents(
        context.targetIssue.components,
        context.recentIncidents
      ),
      owners: sortedOwners(context.componentOwners),
      workspaceEntities: context.workspaceEntities,
    },
    source: context.source,
    generatedAt: new Date().toISOString(),
  };

  return {
    ...analysisWithoutSummary,
    prSummaryMarkdown: buildPrSummaryMarkdown(analysisWithoutSummary),
  };
}
