/**
 * ShipGuard shared TypeScript interfaces.
 * Every payload crossing service, Rovo action, MCP, and UI resolver boundaries
 * is typed here. No `any` is permitted.
 */

/* ======================================================================== */
/* Common                                                                   */
/* ======================================================================== */

export type RiskTier = 'SAFE_TO_SHIP' | 'REVIEW_REQUIRED' | 'BLOCKED';

/* ======================================================================== */
/* Teamwork Graph entities                                                  */
/* ======================================================================== */

export interface JiraIssue {
  key: string;
  id: string;
  summary: string;
  status: string;
  statusCategory: 'To Do' | 'In Progress' | 'Done';
  assigneeAccountId?: string;
  reporterAccountId?: string;
  components: string[];
  created: string;
  updated: string;
  url: string;
}

export interface ConfluencePage {
  pageId: string;
  title: string;
  spaceKey: string;
  contentType: 'page' | 'blogpost';
  url: string;
  created: string;
  lastModified: string;
  isAdr: boolean;
  linkedIssueKeys: string[];
}

export interface IncidentTicket {
  key: string;
  summary: string;
  severity: 'P1' | 'P2' | 'P3' | 'P4';
  status: string;
  component: string;
  created: string;
  resolved?: string;
  url: string;
}

export interface ComponentOwner {
  accountId: string;
  displayName: string;
  email?: string;
  components: string[];
}

export interface BlockingIssue {
  issue: JiraIssue;
  relationship: 'blocks' | 'isBlockedBy';
  direction: 'upstream' | 'downstream';
}

export interface ContextDriftSignal {
  page: ConfluencePage;
  ticketCreated: string;
  pageLastModified: string;
  driftDays: number;
  isStale: boolean;
}

export interface TeamworkGraphContext {
  targetIssue: JiraIssue;
  blockers: BlockingIssue[];
  linkedConfluencePages: ConfluencePage[];
  contextDrift: ContextDriftSignal[];
  recentIncidents: IncidentTicket[];
  componentOwners: ComponentOwner[];
  queriedAt: string;
  source: 'mock' | 'live';
}

/* ======================================================================== */
/* Risk scoring                                                             */
/* ======================================================================== */

export interface SignalScore {
  signal:
    | 'ACTIVE_BLOCKER'
    | 'STALE_ADR'
    | 'RECENT_COMPONENT_INCIDENT'
    | 'MISSING_OWNER_SIGN_OFF';
  points: number;
  reason: string;
  evidence: string[];
}

export interface RiskScoreBreakdown {
  baseScore: number;
  totalScore: number;
  tier: RiskTier;
  signals: SignalScore[];
}

export interface MitigationStep {
  step: string;
  ownerAccountId: string;
  jiraKey?: string;
  confluencePageId?: string;
  citation: string;
}

export interface GateAnalysisResult {
  issueKey: string;
  score: number;
  tier: RiskTier;
  breakdown: RiskScoreBreakdown;
  mitigations: MitigationStep[];
  evidence: {
    blockers: BlockingIssue[];
    staleAdrs: ContextDriftSignal[];
    incidents: IncidentTicket[];
    owners: ComponentOwner[];
  };
  generatedAt: string;
}

/* ======================================================================== */
/* Rovo action contracts (primitive inputs only)                            */
/* ======================================================================== */

export interface AnalyzeReleaseReadinessInput {
  issueKey: string;
}

export interface AnalyzeReleaseReadinessOutput {
  analysis: GateAnalysisResult;
}

export interface PostGateReportToJiraInput {
  issueKey: string;
}

export interface PostGateReportToJiraOutput {
  commentId: string;
  success: boolean;
}

export interface CreateMitigationSubtaskInput {
  parentIssueKey: string;
  summary: string;
  ownerAccountId?: string;
}

export interface CreateMitigationSubtaskOutput {
  subtaskKey: string;
  success: boolean;
}

/* ======================================================================== */
/* MCP JSON-RPC 2.0 contracts                                               */
/* ======================================================================== */

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcSuccessResponse {
  jsonrpc: '2.0';
  id: string | number;
  result: unknown;
}

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcErrorResponse {
  jsonrpc: '2.0';
  id: string | number;
  error: JsonRpcError;
}

export type JsonRpcResponse = JsonRpcSuccessResponse | JsonRpcErrorResponse;

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpToolCallParams {
  name: string;
  arguments: Record<string, unknown>;
}

/* ======================================================================== */
/* UI resolver contracts                                                    */
/* ======================================================================== */

export interface GetGateAnalysisInput {
  issueKey: string;
}

export interface GetGateAnalysisOutput {
  analysis: GateAnalysisResult;
}

export interface ExecuteMitigationInput {
  parentIssueKey: string;
  ownerAccountId: string;
  analysis: GateAnalysisResult;
}

export interface ExecuteMitigationOutput {
  subtaskKey: string;
  success: boolean;
}

export interface GetMcpConfigSnippetOutput {
  snippet: string;
  endpointUrl: string;
}
