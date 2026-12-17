import Resolver from '@forge/resolver';
import { GetGateAnalysisInput, GetGateAnalysisOutput, ExecuteMitigationInput, ExecuteMitigationOutput, GetMcpConfigSnippetOutput, PostGateReportToJiraInput, PostGateReportToJiraOutput } from '../types/shipguard';
declare const resolver: Resolver;
export { resolver };
export declare const uiResolver: (payload: {
    call: {
        functionKey: string;
        payload?: unknown;
        jobId?: string;
    };
    context: import("@forge/resolver/out/shared").Context;
}, backendRuntimePayload?: Record<string, any>) => Promise<unknown>;
export type { GetGateAnalysisInput, GetGateAnalysisOutput, ExecuteMitigationInput, ExecuteMitigationOutput, GetMcpConfigSnippetOutput, PostGateReportToJiraInput, PostGateReportToJiraOutput, };
