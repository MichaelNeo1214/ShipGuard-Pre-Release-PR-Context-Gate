import {
  TeamworkGraphContext,
  GateAnalysisResult,
  RiskTier,
  RiskScoreBreakdown,
  SignalScore,
  MitigationStep,
  BlockingIssue,
  ContextDriftSignal,
  IncidentTicket,
  ComponentOwner,
  WorkspaceEntity,
} from '../types/shipguard';
import {
  RISK_WEIGHTS,
  SCORE_SAFE_TO_SHIP_MIN,
  SCORE_REVIEW_REQUIRED_MIN,
  MAX_CONFIDENCE_SCORE,
  MIN_CONFIDENCE_SCORE,
} from '../config/constants';

/* ======================================================================== */
/* Signal computation                                                       */
/* ======================================================================== */

function computeActiveBlockerSignal(
  blockers: BlockingIssue[]
): SignalScore | null {
  const active = blockers.filter(
    (b) => b.issue.statusCategory !== 'Done'
  );
  if (active.length === 0) {
    return null;
  }
  return {
    signal: 'ACTIVE_BLOCKER',
    points: RISK_WEIGHTS.ACTIVE_BLOCKER * active.length,
    reason: `${active.length} unresolved blocking issue(s) detected`,
    evidence: active.map(
      (b) => `${b.issue.key}: ${b.issue.summary} [${b.direction} - ${b.issue.status}]`
    ),
  };
}

function computeStaleAdrSignal(
  drift: ContextDriftSignal[]
): SignalScore | null {
  const stale = drift.filter((d) => d.isStale);
  if (stale.length === 0) {
    return null;
  }
  return {
    signal: 'STALE_ADR',
    points: RISK_WEIGHTS.STALE_ADR * stale.length,
    reason: `${stale.length} stale Architecture Decision Record(s) detected (context drift)`,
    evidence: stale.map(
      (d) =>
        `${d.page.pageId} (${d.page.title}): ${d.driftDays} days since last update vs ticket created`
    ),
  };
}

function computeRecentIncidentSignal(
  targetComponents: string[],
  incidents: IncidentTicket[]
): SignalScore | null {
  const componentSet = new Set(targetComponents);
  const recent = incidents.filter(
    (inc) =>
      componentSet.has(inc.component) && (inc.severity === 'P1' || inc.severity === 'P2')
  );
  if (recent.length === 0) {
    return null;
  }
  return {
    signal: 'RECENT_COMPONENT_INCIDENT',
    points: RISK_WEIGHTS.RECENT_COMPONENT_INCIDENT * recent.length,
    reason: `${recent.length} recent P1/P2 incident(s) on same component(s)`,
    evidence: recent.map(
      (inc) => `${inc.key}: ${inc.summary} (${inc.severity})`
    ),
  };
}

function computeMissingOwnerSignal(
  owners: ComponentOwner[],
  targetIssueKey: string
): SignalScore | null {
  if (owners.length > 0) {
    return null;
  }
  return {
    signal: 'MISSING_OWNER_SIGN_OFF',
    points: RISK_WEIGHTS.MISSING_OWNER_SIGN_OFF,
    reason: 'No component owner assigned for sign-off',
    evidence: [`Issue ${targetIssueKey} has no assigned component owner`],
  };
}

/* ======================================================================== */
/* Mitigation generation                                                    */
/* ======================================================================== */

function generateBlockerMitigations(active: BlockingIssue[]): MitigationStep[] {
  return active.map((b) => ({
    step: `Resolve or close blocking issue ${b.issue.key} before shipping`,
    ownerAccountId: b.issue.assigneeAccountId ?? 'unassigned',
    jiraKey: b.issue.key,
    citation: `Jira ${b.issue.key}: ${b.issue.summary} (${b.issue.status})`,
  }));
}

function generateStaleAdrMitigations(stale: ContextDriftSignal[]): MitigationStep[] {
  return stale.map((d) => ({
    step: `Review and update stale ADR ${d.page.pageId} to align with current implementation`,
    ownerAccountId: 'unassigned',
    confluencePageId: d.page.pageId,
    citation: `Confluence ${d.page.pageId}: ${d.page.title} (${d.driftDays} days stale)`,
  }));
}

function generateIncidentMitigations(
  targetComponents: string[],
  incidents: IncidentTicket[]
): MitigationStep[] {
  const componentSet = new Set(targetComponents);
  const relevant = incidents.filter(
    (inc) =>
      componentSet.has(inc.component) && (inc.severity === 'P1' || inc.severity === 'P2')
  );
  return relevant.map((inc) => ({
    step: `Review incident postmortem for ${inc.key} and verify root cause is addressed`,
    ownerAccountId: 'unassigned',
    jiraKey: inc.key,
    citation: `Jira ${inc.key}: ${inc.summary} (${inc.severity}, ${inc.component})`,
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
        step: `Assign a component owner for components ${targetComponents.join(', ')} and obtain sign-off`,
        ownerAccountId: 'unassigned',
        jiraKey: targetIssueKey,
        citation: `Jira ${targetIssueKey}: no component owner assigned`,
      },
    ];
  }
  return owners.map((o) => ({
    step: `Obtain explicit sign-off from component owner ${o.displayName}`,
    ownerAccountId: o.accountId,
    jiraKey: targetIssueKey,
    citation: `Component owner ${o.accountId} (${o.displayName}) for components ${o.components.join(', ')}`,
  }));
}

/* ======================================================================== */
/* Public entry point                                                       */
/* ======================================================================== */

export function scoreRisk(context: TeamworkGraphContext): GateAnalysisResult {
  const baseScore = MAX_CONFIDENCE_SCORE;
  const signals: SignalScore[] = [];

  const blockerSignal = computeActiveBlockerSignal(context.blockers);
  if (blockerSignal) signals.push(blockerSignal);

  const adrSignal = computeStaleAdrSignal(context.contextDrift);
  if (adrSignal) signals.push(adrSignal);

  const incidentSignal = computeRecentIncidentSignal(
    context.targetIssue.components,
    context.recentIncidents
  );
  if (incidentSignal) signals.push(incidentSignal);

  const ownerSignal = computeMissingOwnerSignal(
    context.componentOwners,
    context.targetIssue.key
  );
  if (ownerSignal) signals.push(ownerSignal);

  // Compute total score
  const totalDeduction = signals.reduce((sum, s) => sum + s.points, 0);
  let totalScore = baseScore + totalDeduction;
  totalScore = Math.max(
    MIN_CONFIDENCE_SCORE,
    Math.min(MAX_CONFIDENCE_SCORE, totalScore)
  );

  // Determine tier
  let tier: RiskTier;
  if (totalScore >= SCORE_SAFE_TO_SHIP_MIN) {
    tier = 'SAFE_TO_SHIP';
  } else if (totalScore >= SCORE_REVIEW_REQUIRED_MIN) {
    tier = 'REVIEW_REQUIRED';
  } else {
    tier = 'BLOCKED';
  }

  const breakdown: RiskScoreBreakdown = {
    baseScore,
    totalScore,
    tier,
    signals,
  };

  // Generate mitigations
  const mitigations: MitigationStep[] = [];

  const activeBlockers = context.blockers.filter(
    (b) => b.issue.statusCategory !== 'Done'
  );
  mitigations.push(...generateBlockerMitigations(activeBlockers));

  const staleAdrs = context.contextDrift.filter((d) => d.isStale);
  mitigations.push(...generateStaleAdrMitigations(staleAdrs));

  mitigations.push(
    ...generateIncidentMitigations(
      context.targetIssue.components,
      context.recentIncidents
    )
  );

  mitigations.push(
    ...generateOwnerMitigation(
      context.targetIssue.components,
      context.componentOwners,
      context.targetIssue.key
    )
  );

  const analysis: GateAnalysisResult = {
    issueKey: context.targetIssue.key,
    score: totalScore,
    tier,
    breakdown,
    mitigations,
    evidence: {
      blockers: context.blockers,
      staleAdrs: context.contextDrift.filter((d) => d.isStale),
      incidents: context.recentIncidents,
      owners: context.componentOwners,
      workspaceEntities: context.workspaceEntities,
    },
    source: context.source,
    generatedAt: new Date().toISOString(),
  };

  return analysis;
}
