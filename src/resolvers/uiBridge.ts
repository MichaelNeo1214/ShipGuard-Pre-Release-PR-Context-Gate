import Resolver, { Request } from '@forge/resolver';
import { getTeamworkGraphContext } from '../services/teamworkGraph';
import { scoreRisk } from '../services/riskScorer';
import {
  createMitigationSubtask as rovoCreateMitigationSubtask,
  postGateReportToJira as rovoPostGateReportToJira,
} from '../rovo/actions';
import {
  GetGateAnalysisInput,
  GetGateAnalysisOutput,
  ExecuteMitigationInput,
  ExecuteMitigationOutput,
  GetMcpConfigSnippetOutput,
  PostGateReportToJiraInput,
  PostGateReportToJiraOutput,
  MAX_SUMMARY_LENGTH,
} from '../types/shipguard';
import { SHIPGUARD_MCP_ENDPOINT_URL } from '../config/constants';

const resolver = new Resolver();

interface IssueKeyPayload {
  issueKey?: string;
}

/**
 * Resolve the issue key from the resolver request payload or from the
 * Forge issue panel context when the payload omits it.
 */
function resolveIssueKey(request: Request<IssueKeyPayload>): string | undefined {
  const payload = request.payload;
  if (payload && typeof payload.issueKey === 'string' && payload.issueKey.trim()) {
    return payload.issueKey.trim();
  }
  const context = request.context as
    | { extension?: { issue?: { key?: string } } }
    | undefined;
  return context?.extension?.issue?.key;
}

/**
 * getGateAnalysis — returns the full GateAnalysisResult for the issue panel.
 */
resolver.define<GetGateAnalysisInput, GetGateAnalysisOutput>(
  'getGateAnalysis',
  async (request: Request<GetGateAnalysisInput>) => {
    const issueKey = resolveIssueKey(
      request as unknown as Request<IssueKeyPayload>
    );
    if (!issueKey) {
      throw new Error('No issueKey provided in payload or resolver context');
    }
    const graphContext = await getTeamworkGraphContext(issueKey);
    const analysis = scoreRisk(graphContext);
    return { analysis };
  }
);

/**
 * executeMitigation — recomputes the gate server-side (never trusts client
 * analysis) and creates a mitigation subtask through the validated Rovo action.
 */
resolver.define<ExecuteMitigationInput, ExecuteMitigationOutput>(
  'executeMitigation',
  async (request: Request<ExecuteMitigationInput>) => {
    const input = request.payload;
    if (!input || typeof input.parentIssueKey !== 'string') {
      throw new Error('parentIssueKey is required');
    }

    const graphContext = await getTeamworkGraphContext(input.parentIssueKey);
    const analysis = scoreRisk(graphContext);

    const requestedOwner =
      typeof input.ownerAccountId === 'string' && input.ownerAccountId.trim()
        ? input.ownerAccountId.trim()
        : undefined;
    const ownerAccountId =
      requestedOwner ?? analysis.evidence.owners[0]?.accountId;

    const summary = (
      analysis.mitigations[0]?.step ??
      `Resolve release gate risks for ${analysis.issueKey}`
    )
      .trim()
      .slice(0, MAX_SUMMARY_LENGTH);

    const result = await rovoCreateMitigationSubtask({
      parentIssueKey: input.parentIssueKey,
      summary,
      ...(ownerAccountId ? { ownerAccountId } : {}),
    });
    return { subtaskKey: result.subtaskKey, success: result.success };
  }
);

/**
 * postReportToJira — posts the ADF risk audit comment on the target issue.
 */
resolver.define<PostGateReportToJiraInput, PostGateReportToJiraOutput>(
  'postReportToJira',
  async (request: Request<PostGateReportToJiraInput>) => {
    const issueKey = resolveIssueKey(
      request as unknown as Request<IssueKeyPayload>
    );
    if (!issueKey) {
      throw new Error('No issueKey provided in payload or resolver context');
    }
    return rovoPostGateReportToJira({ issueKey });
  }
);

/**
 * getMcpConfigSnippet — returns an HTTP MCP client config snippet with a
 * redacted bearer token placeholder (never the live secret value).
 */
resolver.define<unknown, GetMcpConfigSnippetOutput>(
  'getMcpConfigSnippet',
  async () => {
    const endpointUrl = SHIPGUARD_MCP_ENDPOINT_URL;
    const snippet = JSON.stringify(
      {
        servers: {
          shipguard: {
            url: endpointUrl,
            headers: {
              Authorization: 'Bearer <YOUR_SHIPGUARD_MCP_BEARER_TOKEN>',
            },
          },
        },
      },
      null,
      2
    );
    return { snippet, endpointUrl };
  }
);

export { resolver };
export const uiResolver = resolver.getDefinitions();

export type {
  GetGateAnalysisInput,
  GetGateAnalysisOutput,
  ExecuteMitigationInput,
  ExecuteMitigationOutput,
  GetMcpConfigSnippetOutput,
  PostGateReportToJiraInput,
  PostGateReportToJiraOutput,
};
