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
 * Resolve the issue key from the extension context. Rejects requests missing a
 * context issue key or with a mismatched payload issueKey, so a tampered
 * frontend call can't make the app (which runs asApp) touch another issue.
 */
function resolveIssueKey(request: Request<{ issueKey?: string }>): string {
  const contextKey = request.context?.extension?.issue?.key as string | undefined;
  if (!contextKey) {
    throw new Error('Missing issue key in resolver context');
  }
  const payloadKey = (request.payload as { issueKey?: string } | undefined)?.issueKey;
  if (payloadKey && payloadKey.toUpperCase() !== contextKey.toUpperCase()) {
    throw new Error('issueKey does not match the issue this panel is shown on');
  }
  return contextKey;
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
    const parentIssueKey = resolveIssueKey(
      { ...request, payload: { issueKey: input?.parentIssueKey } } as unknown as Request<{ issueKey?: string }>
    );
    const result = await rovoCreateMitigationSubtask({
      parentIssueKey,
      summary:
        input?.analysis?.mitigations?.[0]?.step ??
        `Mitigate risks for ${parentIssueKey}`,
      ownerAccountId: input?.ownerAccountId,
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
