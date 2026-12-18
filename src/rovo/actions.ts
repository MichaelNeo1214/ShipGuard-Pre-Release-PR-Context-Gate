import API, { route } from '@forge/api';
import { getTeamworkGraphContext } from '../services/teamworkGraph';
import { scoreRisk } from '../services/riskScorer';
import {
  AnalyzeReleaseReadinessOutput,
  PostGateReportToJiraOutput,
  CreateMitigationSubtaskOutput,
} from '../types/shipguard';
import {
  assertIssueKey,
  assertOptionalAccountId,
  sanitizeSummary,
  untrustedText,
} from '../security/validation';

/* ======================================================================== */
/* Atlassian Document Format (ADF) types                                    */
/* ======================================================================== */

interface AdfTextNode {
  type: 'text';
  text: string;
}

interface AdfParagraphNode {
  type: 'paragraph';
  content: AdfTextNode[];
}

interface AdfDocument {
  type: 'doc';
  version: number;
  content: AdfParagraphNode[];
}

function buildAdfDocument(parts: string[]): AdfDocument {
  return {
    type: 'doc',
    version: 1,
    content: parts.map((part) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: part }],
    })),
  };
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
 * Resolves the subtask issue type ID for a given project key.
 * Handles both "Sub-task" and "Subtask" naming conventions across Jira templates.
 */
async function resolveSubtaskIssueTypeId(projectKey: string): Promise<string> {
  const response = await API.asApp().requestJira(
    route`/rest/api/3/project/${projectKey}`
  );
  if (!response.ok) {
    throw new Error(`Could not load project ${projectKey} (HTTP ${response.status})`);
  }
  const project: JiraProjectResponse = await response.json();

  const subtaskType = project.issueTypes.find(
    (it) => it.subtask && (it.name === 'Sub-task' || it.name === 'Subtask')
  );

  if (!subtaskType) {
    throw new Error(
      `No subtask issue type found for project ${projectKey}`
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
  const issueKey = assertIssueKey(input?.issueKey);
  const context = await getTeamworkGraphContext(issueKey);
  const analysis = scoreRisk(context);
  return { analysis };
}

/* ======================================================================== */
/* postGateReportToJira                                                     */
/* ======================================================================== */

export async function postGateReportToJira(input: {
  issueKey: string;
}): Promise<PostGateReportToJiraOutput> {
  const issueKey = assertIssueKey(input?.issueKey);
  const context = await getTeamworkGraphContext(issueKey);
  const analysis = scoreRisk(context);

  const adfBody: AdfDocument = buildAdfDocument([
    `## ShipGuard Release Gate Audit`,
    `**Issue:** ${analysis.issueKey}`,
    `**Ship Confidence Score:** ${analysis.score} / 100`,
    `**Risk Tier:** ${analysis.tier}`,
    `**Generated:** ${analysis.generatedAt}`,
    '',
    `### Risk Signals`,
    ...analysis.breakdown.signals.map(
      (s) => `- ${untrustedText(s.reason)} (${s.points} pts)`
    ),
    analysis.breakdown.signals.length === 0
      ? `- No risk signals detected. All context checks passed.`
      : '',
    '',
    `### Mitigation Steps`,
    ...analysis.mitigations.map(
      (m) => `- ${untrustedText(m.step)} — ${untrustedText(m.citation)}`
    ),
    analysis.mitigations.length === 0
      ? `- No mitigation steps required.`
      : '',
    '',
    `### Evidence`,
    `Upstream blockers: ${analysis.evidence.blockers.length}`,
    `Stale ADRs: ${analysis.evidence.staleAdrs.length}`,
    `Recent incidents: ${analysis.evidence.incidents.length}`,
    `Component owners: ${analysis.evidence.owners.length}`,
  ]);

  const response = await API.asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}/comment`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ body: adfBody }),
    }
  );

  if (!response.ok) {
    throw new Error(`Jira rejected the audit comment (HTTP ${response.status})`);
  }
  const json = (await response.json()) as { id: string };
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
  const parentIssueKey = assertIssueKey(input?.parentIssueKey, 'parentIssueKey');
  const summary = sanitizeSummary(input?.summary);
  const ownerAccountId = assertOptionalAccountId(input?.ownerAccountId);

  const parentResponse = await API.asApp().requestJira(
    route`/rest/api/3/issue/${parentIssueKey}?fields=project`
  );
  if (!parentResponse.ok) {
    throw new Error('Parent issue not found or not accessible');
  }
  const parentJson = (await parentResponse.json()) as {
    id: string;
    key: string;
    fields: { project: { key: string; id: string } };
  };
  const projectKey = parentJson.fields?.project?.key;
  if (!parentJson.id || !parentJson.key || !projectKey) {
    throw new Error('Parent issue is missing required fields');
  }

  const subtaskTypeId = await resolveSubtaskIssueTypeId(projectKey);

  const fields: Record<string, unknown> = {
    project: { key: projectKey },
    summary,
    issuetype: { id: subtaskTypeId },
    parent: { id: parentJson.id },
    description: {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Auto-created by ShipGuard mitigation gate. Resolve this subtask before shipping.',
            },
          ],
        },
      ],
    },
  };

  if (ownerAccountId) {
    fields['assignee'] = { accountId: ownerAccountId };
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

  if (!createResponse.ok) {
    throw new Error(`Jira rejected subtask creation (HTTP ${createResponse.status})`);
  }
  const createJson = (await createResponse.json()) as {
    id: string;
    key: string;
  };
  return { subtaskKey: createJson.key, success: true };
}
