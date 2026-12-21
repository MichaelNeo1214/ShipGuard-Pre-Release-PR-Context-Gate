import API, { route } from '@forge/api';
import { getTeamworkGraphContext } from '../services/teamworkGraph';
import { scoreRisk } from '../services/riskScorer';
import {
  AnalyzeReleaseReadinessOutput,
  GateAnalysisResult,
  PostGateReportToJiraOutput,
  CreateMitigationSubtaskOutput,
} from '../types/shipguard';
import {
  requireValidIssueKey,
  requireValidProjectKey,
  validateSummary,
  validateAccountId,
  sanitizeUntrustedText,
} from '../utils/inputValidation';
import { logAudit } from '../utils/auditLog';
import { UPSTREAM_REQUEST_TIMEOUT_MS } from '../config/constants';

/* ======================================================================== */
/* Atlassian Document Format (ADF) nodes                                    */
/* ======================================================================== */

interface AdfTextNode {
  type: 'text';
  text: string;
}

interface AdfParagraphNode {
  type: 'paragraph';
  content: AdfTextNode[];
}

interface AdfHeadingNode {
  type: 'heading';
  attrs: { level: number };
  content: AdfTextNode[];
}

interface AdfListItemNode {
  type: 'listItem';
  content: AdfParagraphNode[];
}

interface AdfBulletListNode {
  type: 'bulletList';
  content: AdfListItemNode[];
}

type AdfBlockNode =
  | AdfParagraphNode
  | AdfHeadingNode
  | AdfBulletListNode;

interface AdfDocument {
  type: 'doc';
  version: number;
  content: AdfBlockNode[];
}

function adfText(value: string): AdfTextNode {
  return { type: 'text', text: String(sanitizeUntrustedText(value)) };
}

function adfParagraph(value: string): AdfParagraphNode {
  return { type: 'paragraph', content: [adfText(value)] };
}

function adfHeading(value: string, level: number): AdfHeadingNode {
  return {
    type: 'heading',
    attrs: { level },
    content: [adfText(value)],
  };
}

function adfBulletList(items: string[]): AdfBulletListNode {
  return {
    type: 'bulletList',
    content: items.map((item) => ({
      type: 'listItem',
      content: [adfParagraph(item)],
    })),
  };
}

function buildGateAuditDocument(analysis: GateAnalysisResult): AdfDocument {
  const content: AdfBlockNode[] = [
    adfHeading('ShipGuard Release Gate Audit', 2),
    adfParagraph(`Issue: ${analysis.issueKey}`),
    adfParagraph(`Ship Confidence Score: ${analysis.score} / 100`),
    adfParagraph(`Risk Tier: ${analysis.tier}`),
    adfParagraph(
      `Data Source: ${analysis.source === 'mock' ? 'MOCK DEMO' : 'LIVE WORKSPACE'}`
    ),
    adfParagraph(`Generated: ${analysis.generatedAt}`),
    adfHeading('Gate Checks', 3),
    adfBulletList(
      analysis.gateChecks.map(
        (check) => `${check.label}: ${check.status} - ${check.detail}`
      )
    ),
  ];

  if (analysis.warnings.length > 0) {
    content.push(
      adfHeading('Context Warnings', 3),
      adfBulletList(analysis.warnings)
    );
  }

  content.push(adfHeading('Risk Signals', 3));

  if (analysis.breakdown.signals.length === 0) {
    content.push(adfParagraph('No risk signals detected. All context checks passed.'));
  } else {
    content.push(
      adfBulletList(
        analysis.breakdown.signals.map(
          (signal) =>
            `${signal.signal}: ${signal.reason} (${signal.points} pts). Evidence: ${signal.evidence.join('; ')}`
        )
      )
    );
  }

  content.push(adfHeading('Mitigation Steps', 3));
  if (analysis.mitigations.length === 0) {
    content.push(adfParagraph('No mitigation steps required.'));
  } else {
    content.push(
      adfBulletList(
        analysis.mitigations.map(
          (step) => `${step.step} (owner: ${step.ownerAccountId}; citation: ${step.citation})`
        )
      )
    );
  }

  content.push(
    adfHeading('Evidence Summary', 3),
    adfBulletList([
      `Upstream/downstream blockers: ${analysis.evidence.blockers.length}`,
      `Stale ADRs: ${analysis.evidence.staleAdrs.length}`,
      `Recent incidents: ${analysis.evidence.incidents.length}`,
      `Component owners: ${analysis.evidence.owners.length}`,
    ])
  );

  return { type: 'doc', version: 1, content };
}

function ensureOk(
  response: { ok: boolean; status: number },
  action: string
): void {
  if (!response.ok) {
    throw new Error(`${action} failed with HTTP ${response.status}`);
  }
}

async function runAuditedAction<T>(
  action: string,
  fn: () => Promise<T>
): Promise<T> {
  try {
    const result = await fn();
    logAudit({
      surface: 'rovo',
      action,
      outcome: 'success',
      statusCode: 200,
    });
    return result;
  } catch (err) {
    logAudit({
      surface: 'rovo',
      action,
      outcome: 'failure',
      statusCode: 500,
      errorCategory: 'action_failed',
    });
    throw err;
  }
}

/* ======================================================================== */
/* Jira project issue type lookup                                           */
/* ======================================================================== */

interface JiraProjectIssueType {
  id: string;
  name: string;
  subtask?: boolean;
  hierarchyLevel?: number;
}

interface JiraProjectResponse {
  id: string;
  key: string;
  name: string;
  issueTypes: JiraProjectIssueType[];
}

interface JiraSubtaskSummary {
  id?: string;
  key?: string;
  fields?: {
    summary?: string;
  };
}

function normalizeComparableSummary(value: string): string {
  return String(value).replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Resolves the project's subtask issue type ID dynamically so the app works
 * with localized or custom Jira issue type names.
 */
async function resolveSubtaskIssueTypeId(projectKey: string): Promise<string> {
  const safeProjectKey = requireValidProjectKey(projectKey);
  const response = await API.asApp().requestJira(
    route`/rest/api/3/project/${safeProjectKey}`,
    { signal: AbortSignal.timeout(UPSTREAM_REQUEST_TIMEOUT_MS) }
  );
  ensureOk(response, 'Project issue type lookup');
  const project = (await response.json()) as JiraProjectResponse;
  const issueTypes = project.issueTypes ?? [];
  const subtaskType = issueTypes.find(
    (it) => it.subtask === true || it.hierarchyLevel === -1
  );

  if (!subtaskType) {
    throw new Error(
      `No subtask issue type found for project ${safeProjectKey}`
    );
  }

  return subtaskType.id;
}

/* ======================================================================== */
/* analyzeReleaseReadiness                                                  */
/* ======================================================================== */

export async function analyzeReleaseReadiness(input: {
  issueKey: string;
}): Promise<AnalyzeReleaseReadinessOutput> {
  return runAuditedAction('analyzeReleaseReadiness', async () => {
    const key = requireValidIssueKey(input.issueKey);
    const context = await getTeamworkGraphContext(key);
    const analysis = scoreRisk(context);
    return { analysis };
  });
}

/* ======================================================================== */
/* postGateReportToJira                                                     */
/* ======================================================================== */

export async function postGateReportToJira(input: {
  issueKey: string;
}): Promise<PostGateReportToJiraOutput> {
  return runAuditedAction('postGateReportToJira', async () => {
    const key = requireValidIssueKey(input.issueKey);
    const context = await getTeamworkGraphContext(key);
    const analysis = scoreRisk(context);
    const adfBody = buildGateAuditDocument(analysis);

    const response = await API.asApp().requestJira(
      route`/rest/api/3/issue/${key}/comment`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ body: adfBody }),
        signal: AbortSignal.timeout(UPSTREAM_REQUEST_TIMEOUT_MS),
      }
    );
    ensureOk(response, 'Audit report comment');

    const json = (await response.json()) as { id: string };
    if (!json.id) {
      throw new Error('Audit report comment response missing id');
    }
    return { commentId: json.id, success: true };
  });
}

/* ======================================================================== */
/* createMitigationSubtask                                                  */
/* ======================================================================== */

export async function createMitigationSubtask(input: {
  parentIssueKey: string;
  summary: string;
  ownerAccountId?: string;
}): Promise<CreateMitigationSubtaskOutput> {
  return runAuditedAction('createMitigationSubtask', async () => {
    const parentKey = requireValidIssueKey(input.parentIssueKey);

    const summaryResult = validateSummary(input.summary);
    if (!summaryResult.valid || !summaryResult.value) {
      throw new Error(summaryResult.error ?? 'Invalid summary');
    }
    const sanitizedSummary = summaryResult.value;

    const parentResponse = await API.asApp().requestJira(
      route`/rest/api/3/issue/${parentKey}?fields=id,key,project,subtasks`,
      { signal: AbortSignal.timeout(UPSTREAM_REQUEST_TIMEOUT_MS) }
    );
    ensureOk(parentResponse, 'Parent issue lookup');
    // Jira returns requested fields under `fields`, not at the top level.
    const parentJson = (await parentResponse.json()) as {
      id?: string;
      key?: string;
      fields?: {
        project?: { key?: string; id?: string };
        subtasks?: JiraSubtaskSummary[];
      };
    };
    const parentProjectKey = parentJson.fields?.project?.key;

    if (!parentJson.id || !parentJson.key || !parentProjectKey) {
      throw new Error('Parent issue is missing required fields');
    }

    // Duplicate guard: a repeat click or retried tool call with the same
    // summary returns the existing subtask instead of creating another one.
    const requestedSummary = normalizeComparableSummary(sanitizedSummary);
    const existingSubtask = (parentJson.fields?.subtasks ?? []).find(
      (subtask) => {
        const existingSummary = subtask.fields?.summary;
        return (
          typeof existingSummary === 'string' &&
          normalizeComparableSummary(
            String(sanitizeUntrustedText(existingSummary))
          ) === requestedSummary
        );
      }
    );
    if (existingSubtask?.key) {
      return {
        subtaskKey: existingSubtask.key,
        success: true,
        alreadyExists: true,
      };
    }

    let validatedOwnerId: string | undefined;
    if (input.ownerAccountId) {
      const ownerResult = validateAccountId(input.ownerAccountId);
      if (!ownerResult.valid || !ownerResult.value) {
        throw new Error(ownerResult.error ?? 'Invalid owner account ID');
      }
      validatedOwnerId = ownerResult.value;
    } else {
      // Owner omitted: safely pick the primary component owner when one exists.
      // Any lookup or validation failure leaves the subtask unassigned.
      try {
        const graphContext = await getTeamworkGraphContext(parentKey);
        const primaryOwner = graphContext.componentOwners[0]?.accountId;
        if (primaryOwner) {
          const ownerResult = validateAccountId(primaryOwner);
          if (ownerResult.valid && ownerResult.value) {
            validatedOwnerId = ownerResult.value;
          }
        }
      } catch {
        validatedOwnerId = undefined;
      }
    }

    const projectKey = requireValidProjectKey(parentProjectKey);
    const subtaskTypeId = await resolveSubtaskIssueTypeId(projectKey);

    const fields: Record<string, unknown> = {
      project: { key: projectKey },
      summary: sanitizedSummary,
      issuetype: { id: subtaskTypeId },
      parent: { id: parentJson.id },
      description: {
        type: 'doc',
        version: 1,
        content: [
          adfParagraph(
            'Auto-created by ShipGuard mitigation gate. Resolve this subtask before shipping.'
          ),
        ],
      },
    };

    if (validatedOwnerId) {
      fields['assignee'] = { accountId: validatedOwnerId };
    }

    const requestCreate = (requestFields: Record<string, unknown>) =>
      API.asApp().requestJira(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fields: requestFields }),
        signal: AbortSignal.timeout(UPSTREAM_REQUEST_TIMEOUT_MS),
      });

    let createResponse = await requestCreate(fields);
    if (!createResponse.ok && createResponse.status === 400 && fields['assignee']) {
      // Mock fixture owners (or removed Jira users) can be rejected as an
      // invalid assignee. Retry once unassigned so the mitigation subtask is
      // still created and the duplicate guard remains effective.
      const unassignedFields = { ...fields };
      delete unassignedFields['assignee'];
      createResponse = await requestCreate(unassignedFields);
    }
    ensureOk(createResponse, 'Mitigation subtask creation');

    const createJson = (await createResponse.json()) as {
      id: string;
      key: string;
    };
    if (!createJson.key) {
      throw new Error('Mitigation subtask response missing key');
    }
    return {
      subtaskKey: createJson.key,
      success: true,
      alreadyExists: false,
    };
  });
}
