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
} from '../types/shipguard';

const resolver = new Resolver();

/**
 * Resolve the issue key from the resolver request.
 * Falls back to request.context.extension.issue.key when payload.issueKey is omitted.
 */
function resolveIssueKey(request: Request<{ issueKey?: string }>): string | undefined {
  const payload = request.payload as { issueKey?: string };
  if (payload?.issueKey) {
    return payload.issueKey;
  }
  return request.context?.extension?.issue?.key;
}

/**
 * getGateAnalysis — bind to Forge UI Kit panel for Member 2.
 * Returns the full GateAnalysisResult for display in the UI.
 * Falls back to context issue key when payload.issueKey is omitted.
 */
resolver.define<GetGateAnalysisInput, GetGateAnalysisOutput>(
  'getGateAnalysis',
  async (request: Request<GetGateAnalysisInput>) => {
    const issueKey = resolveIssueKey(request as unknown as Request<{ issueKey?: string }>);
    if (!issueKey) {
      throw new Error('No issueKey provided in payload or resolver context');
    }
    const graphContext = await getTeamworkGraphContext(issueKey);
    const analysis = scoreRisk(graphContext);
    return { analysis };
  }
);

/**
 * executeMitigation — bind to Forge UI Kit action button for Member 2.
 * Creates a mitigation subtask via the Rovo action handler.
 */
resolver.define<ExecuteMitigationInput, ExecuteMitigationOutput>(
  'executeMitigation',
  async (request: Request<ExecuteMitigationInput>) => {
    const input = request.payload;
    const result = await rovoCreateMitigationSubtask({
      parentIssueKey: input.parentIssueKey,
      summary:
        input.analysis.mitigations[0]?.step ??
        `Mitigate risks for ${input.parentIssueKey}`,
      ownerAccountId: input.ownerAccountId,
    });
    return { subtaskKey: result.subtaskKey, success: result.success };
  }
);

/**
 * postReportToJira — bind to Forge UI Kit action button for Member 2.
 * Posts the ADF risk audit comment on the target Jira issue directly.
 * Falls back to context issue key when payload.issueKey is omitted.
 */
resolver.define<PostGateReportToJiraInput, PostGateReportToJiraOutput>(
  'postReportToJira',
  async (request: Request<PostGateReportToJiraInput>) => {
    const issueKey = resolveIssueKey(request as unknown as Request<{ issueKey?: string }>);
    if (!issueKey) {
      throw new Error('No issueKey provided in payload or resolver context');
    }
    return rovoPostGateReportToJira({ issueKey });
  }
);

/**
 * getMcpConfigSnippet — returns a copy-paste MCP client config snippet
 * plus the webtrigger endpoint URL for Member 2's UI Kit MCP config panel.
 */
resolver.define<unknown, GetMcpConfigSnippetOutput>(
  'getMcpConfigSnippet',
  async () => {
    const endpointUrl = 'https://api.atlassian.com/mcp';
    const snippet = JSON.stringify(
      {
        servers: {
          shipguard: {
            command: 'npx',
            args: ['mcp-remote-client', endpointUrl],
            env: {
              SHIPGUARD_MCP_ENDPOINT: endpointUrl,
              SHIPGUARD_MCP_BEARER_TOKEN: '<YOUR_SHIPGUARD_MCP_BEARER_TOKEN>',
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
