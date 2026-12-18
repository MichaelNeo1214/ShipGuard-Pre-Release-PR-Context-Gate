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
    adfParagraph(`Generated: ${analysis.generatedAt}`),
    adfHeading('Risk Signals', 3),
  ];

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

/* ======================================================================== */
/* Jira project issue type lookup                                           */
/* ======================================================================== */

interface JiraProjectIssueType {
  id: string;
  name: string;
  subtask: boolean;
}

interface JiraProjectResponse {
  id: string;
  key: string;
  name: string;
  issueTypes: JiraProjectIssueType[];
}

/**
 * Resolves the project's subtask issue type ID dynamically so the app works
 * with localized or custom Jira issue type names.
 */
async function resolveSubtaskIssueTypeId(projectKey: string): Promise<string> {
  const safeProjectKey = requireValidProjectKey(projectKey);
  const response = await API.asApp().requestJira(
    route`/rest/api/3/project/${safeProjectKey}`
  );
  ensureOk(response, 'Project issue type lookup');
  const project = (await response.json()) as JiraProjectResponse;
  const subtaskType = project.issueTypes.find((it) => it.subtask);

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
  const key = requireValidIssueKey(input.issueKey);
  const context = await getTeamworkGraphContext(key);
  const analysis = scoreRisk(context);
  return { analysis };
}

/* ======================================================================== */
/* postGateReportToJira                                                     */
/* ======================================================================== */

export async function postGateReportToJira(input: {
  issueKey: string;
}): Promise<PostGateReportToJiraOutput> {
  const key = requireValidIssueKey(input.issueKey);
  const context = await getTeamworkGraphContext(key);
  const analysis = scoreRisk(context);
  const adfBody = buildGateAuditDocument(analysis);

  const response = await API.asApp().requestJira(
    route`/rest/api/3/issue/${analysis.issueKey}/comment`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ body: adfBody }),
    }
  );
  ensureOk(response, 'Audit report comment');

  const json = (await response.json()) as { id: string };
  if (!json.id) {
    throw new Error('Audit report comment response missing id');
  }
  return { commentId: json.id, success: true };
}

/* ======================================================================== */
/* createMitigationSubtask                                                  */
/* ======================================================================== */

export async function createMitigationSubtask(input: {
  parentIssueKey: string;
  summary: string;
  ownerAccountId?: string;
}): Promise<CreateMitigationSubtaskOutput> {
  const parentKey = requireValidIssueKey(input.parentIssueKey);

  const summaryResult = validateSummary(input.summary);
  if (!summaryResult.valid || !summaryResult.value) {
    throw new Error(summaryResult.error ?? 'Invalid summary');
  }
  const sanitizedSummary = summaryResult.value;

  let validatedOwnerId: string | undefined;
  if (input.ownerAccountId) {
    const ownerResult = validateAccountId(input.ownerAccountId);
    if (!ownerResult.valid || !ownerResult.value) {
      throw new Error(ownerResult.error ?? 'Invalid owner account ID');
    }
    validatedOwnerId = ownerResult.value;
  }

  const parentResponse = await API.asApp().requestJira(
    route`/rest/api/3/issue/${parentKey}?fields=id,key,project`
  );
  ensureOk(parentResponse, 'Parent issue lookup');
  const parentJson = (await parentResponse.json()) as {
    id?: string;
    key?: string;
    project?: { key?: string; id?: string };
  };

  if (!parentJson.id || !parentJson.key || !parentJson.project?.key) {
    throw new Error('Parent issue is missing required fields');
  }

  const projectKey = requireValidProjectKey(parentJson.project.key);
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

  const createResponse = await API.asApp().requestJira(
    route`/rest/api/3/issue`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
    }
  );
  ensureOk(createResponse, 'Mitigation subtask creation');

  const createJson = (await createResponse.json()) as {
    id: string;
    key: string;
  };
  if (!createJson.key) {
    throw new Error('Mitigation subtask response missing key');
  }
  return { subtaskKey: createJson.key, success: true };
}
