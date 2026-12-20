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
import { toSafeHttpsUrl } from '../utils/inputValidation';
import { logAudit } from '../utils/auditLog';

const resolver = new Resolver();

interface IssueKeyPayload {
  issueKey?: string;
}

interface ResolverRequestContext {
  extension?: { issue?: { key?: string } };
}

function getContextIssueKey(request: { context?: unknown }): string | undefined {
  const context = request.context as ResolverRequestContext | undefined;
  const key = context?.extension?.issue?.key;
  return typeof key === 'string' && key.trim() ? key.trim() : undefined;
}

/**
 * Resolve the issue key from the issue panel context. A payload key is accepted
 * only when no context key exists (for example, offline tests), and must match
 * the context key when both are present.
 */
function resolveIssueKey(
  request: Request<IssueKeyPayload>
): string | undefined {
  const payload = request.payload;
  const payloadKey =
    payload && typeof payload.issueKey === 'string' && payload.issueKey.trim()
      ? payload.issueKey.trim()
      : undefined;
  const contextKey = getContextIssueKey(request);
  if (contextKey) {
    if (payloadKey && payloadKey !== contextKey) {
      throw new Error('issueKey does not match the current issue context');
    }
    return contextKey;
  }
  return payloadKey;
}

async function runAuditedResolver<T>(
  action: string,
  fn: () => Promise<T>
): Promise<T> {
  try {
    const result = await fn();
    logAudit({
      surface: 'ui',
      action,
      outcome: 'success',
      statusCode: 200,
    });
    return result;
  } catch (err) {
    logAudit({
      surface: 'ui',
      action,
      outcome: 'failure',
      statusCode: 500,
      errorCategory: 'resolver_failed',
    });
    throw err;
  }
}

/**
 * getGateAnalysis — returns the full GateAnalysisResult for the issue panel.
 */
resolver.define<IssueKeyPayload, GetGateAnalysisOutput>(
  'getGateAnalysis',
  (request) =>
    runAuditedResolver('getGateAnalysis', async () => {
      const issueKey = resolveIssueKey(request);
      if (!issueKey) {
        throw new Error('No issueKey provided in payload or resolver context');
      }
      const graphContext = await getTeamworkGraphContext(issueKey);
      const analysis = scoreRisk(graphContext);
      return { analysis };
    })
);

/**
 * executeMitigation — recomputes the gate server-side (never trusts client
 * analysis or client-supplied owner values) and creates a mitigation subtask
 * through the validated Rovo action.
 */
resolver.define<ExecuteMitigationInput, ExecuteMitigationOutput>(
  'executeMitigation',
  (request) =>
    runAuditedResolver('executeMitigation', async () => {
      const input = request.payload;
      if (!input) {
        throw new Error('parentIssueKey is required');
      }

      const contextKey = getContextIssueKey(request);
      const payloadKey =
        typeof input.parentIssueKey === 'string' && input.parentIssueKey.trim()
          ? input.parentIssueKey.trim()
          : undefined;
      if (contextKey && payloadKey && payloadKey !== contextKey) {
        throw new Error('parentIssueKey does not match the current issue context');
      }
      const parentIssueKey = contextKey ?? payloadKey;
      if (!parentIssueKey) {
        throw new Error('parentIssueKey is required');
      }

      const graphContext = await getTeamworkGraphContext(parentIssueKey);
      const analysis = scoreRisk(graphContext);

      // Ignore any client-supplied ownerAccountId and derive the owner from
      // server-side analysis evidence.
      const ownerAccountId = analysis.evidence.owners[0]?.accountId;

      const summary = (
        analysis.mitigations[0]?.step ??
        `Resolve release gate risks for ${analysis.issueKey}`
      )
        .trim()
        .slice(0, MAX_SUMMARY_LENGTH);

      const result = await rovoCreateMitigationSubtask({
        parentIssueKey,
        summary,
        ...(ownerAccountId ? { ownerAccountId } : {}),
      });
      return {
        subtaskKey: result.subtaskKey,
        success: result.success,
        alreadyExists: result.alreadyExists,
      };
    })
);

/**
 * postReportToJira — posts the ADF risk audit comment on the target issue.
 */
resolver.define<IssueKeyPayload, PostGateReportToJiraOutput>(
  'postReportToJira',
  (request) =>
    runAuditedResolver('postReportToJira', async () => {
      const issueKey = resolveIssueKey(request);
      if (!issueKey) {
        throw new Error('No issueKey provided in payload or resolver context');
      }
      return rovoPostGateReportToJira({ issueKey });
    })
);

/**
 * getMcpConfigSnippet — returns an HTTP MCP client config snippet with a
 * redacted bearer token placeholder (never the live secret value).
 */
resolver.define<unknown, GetMcpConfigSnippetOutput>(
  'getMcpConfigSnippet',
  () =>
    runAuditedResolver('getMcpConfigSnippet', async () => {
      const rawEndpoint = SHIPGUARD_MCP_ENDPOINT_URL;
      const endpointUrl = rawEndpoint.startsWith('<')
        ? rawEndpoint
        : toSafeHttpsUrl(rawEndpoint) || '<YOUR_MCP_WEBTRIGGER_URL>';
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
    })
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
