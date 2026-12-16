import { AnalyzeReleaseReadinessOutput, PostGateReportToJiraOutput, CreateMitigationSubtaskOutput } from '../types/shipguard';
export declare function analyzeReleaseReadiness(input: {
    issueKey: string;
}): Promise<AnalyzeReleaseReadinessOutput>;
export declare function postGateReportToJira(input: {
    issueKey: string;
}): Promise<PostGateReportToJiraOutput>;
export declare function createMitigationSubtask(input: {
    parentIssueKey: string;
    summary: string;
    ownerAccountId?: string;
}): Promise<CreateMitigationSubtaskOutput>;
