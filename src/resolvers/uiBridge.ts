import Resolver, { Request } from '@forge/resolver';
import { getTeamworkGraphContext } from '../services/teamworkGraph';
import { scoreRisk } from '../services/riskScorer';
import { createMitigationSubtask as rovoCreateMitigationSubtask } from '../rovo/actions';
import {
  GetGateAnalysisInput,
  GetGateAnalysisOutput,
  ExecuteMitigationInput,
  ExecuteMitigationOutput,
  GetMcpConfigSnippetOutput,
} from '../types/shipguard';

const resolver = new Resolver();

/**
 * getGateAnalysis — bind to Forge UI Kit panel for Member 2.
 * Returns the full GateAnalysisResult for display in the UI.
 */
resolver.define<GetGateAnalysisInput, GetGateAnalysisOutput>(
  'getGateAnalysis',
  async (request: Request<GetGateAnalysisInput>) => {
    const input = request.payload;
    const context = await getTeamworkGraphContext(input.issueKey);
    const analysis = scoreRisk(context);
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
              SHIPGUARD_MCP_BEARER_TOKEN: '${SHIPGUARD_MCP_BEARER_TOKEN}',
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
};
