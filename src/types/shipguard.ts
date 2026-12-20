/**
 * ShipGuard shared TypeScript interfaces.
 * Every payload crossing service, Rovo action, MCP, and UI resolver boundaries
 * is typed here. No `any` is permitted.
 */

/* ======================================================================== */
/* Common                                                                   */
/* ======================================================================== */

export type RiskTier = 'SAFE_TO_SHIP' | 'REVIEW_REQUIRED' | 'BLOCKED';

export type GateCheckId =
  | 'blockers'
  | 'adrFreshness'
  | 'incidentHistory'
  | 'ownerSignOff';

export type GateCheckStatus = 'PASS' | 'FAIL' | 'UNAVAILABLE';

export interface GateCheck {
  id: GateCheckId;
  label: string;
  status: GateCheckStatus;
  detail: string;
  evidence: string[];
}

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
  components: string[];
  /**
   * Issue keys for which this owner has an explicit, verified sign-off.
   * Mock fixtures set this deterministically; live mode populates it only from
   * an owner-authored Jira comment containing the ShipGuard sign-off marker.
   */
  signedOffFor?: string[];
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
  workspaceEntities?: WorkspaceEntity[];
  queriedAt: string;
  source: 'mock' | 'live';
  /** Non-fatal context limitations that the caller must surface to users. */
  warnings?: string[];
  /** Gate checks whose upstream data could not be read for this request. */
  unavailableChecks?: GateCheckId[];
}

/** A linked node in the demo context graph (used to make the mock workspace visible). */
export interface WorkspaceEntity {
  kind: 'jira_issue' | 'confluence_page' | 'component_owner';
  ref: string;
  label: string;
  detail: string;
  url: string;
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
  gateChecks: GateCheck[];
  warnings: string[];
  /** Deterministic, sanitized Markdown suitable for a pull-request description. */
  prSummaryMarkdown: string;
  mitigations: MitigationStep[];
  evidence: {
    blockers: BlockingIssue[];
    staleAdrs: ContextDriftSignal[];
    incidents: IncidentTicket[];
    owners: ComponentOwner[];
    workspaceEntities?: WorkspaceEntity[];
  };
  source: 'mock' | 'live';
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
  alreadyExists: boolean;
}

/* ======================================================================== */
/* MCP JSON-RPC 2.0 contracts                                               */
/* ======================================================================== */

export type JsonRpcId = string | number;

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcSuccessResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result: unknown;
}

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcErrorResponse {
  jsonrpc: '2.0';
  id: JsonRpcId | null;
  error: JsonRpcError;
}

export type JsonRpcResponse = JsonRpcSuccessResponse | JsonRpcErrorResponse;

export interface McpToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: McpToolAnnotations;
}

export interface McpToolCallParams {
  name: string;
  arguments: Record<string, unknown>;
}

/* ======================================================================== */
/* Input validation contracts                                               */
/* ======================================================================== */

/**
 * Valid Jira issue key format: PROJECT-123 (uppercase project key, hyphen, digits)
 * Project key: 2-10 uppercase alphanumeric starting with a letter.
 * Issue number: 1-8 digits.
 */
export const JIRA_ISSUE_KEY_REGEX = /^[A-Z][A-Z0-9]{1,9}-\d{1,8}$/;

/**
 * Valid Jira project key: 2-10 uppercase alphanumeric characters starting with a letter.
 */
export const JIRA_PROJECT_KEY_REGEX = /^[A-Z][A-Z0-9]{1,9}$/;

/**
 * Atlassian account ID format: 5-128 chars, alphanumeric, colon, underscore, hyphen.
 */
export const ACCOUNT_ID_REGEX = /^[a-zA-Z0-9:_-]{5,128}$/;

export const MAX_SUMMARY_LENGTH = 255;

/**
 * Validated issue key type — only constructible via validateIssueKey().
 */
export type ValidatedIssueKey = string & { __brand: 'ValidatedIssueKey' };

/**
 * Validated owner account ID type.
 */
export type ValidatedAccountId = string & { __brand: 'ValidatedAccountId' };

/**
 * Sanitized untrusted text — Jira/Confluence text fields stripped of control
 * characters and truncated to prevent prompt injection / XSS.
 */
export type SanitizedText = string & { __brand: 'SanitizedText' };

/**
 * Validation result type.
 */
export interface ValidationResult<T> {
  valid: boolean;
  value?: T;
  error?: string;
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
  /**
   * Optional legacy field. The UI resolver ignores this value and derives the
   * assignee from server-side analysis evidence.
   */
  ownerAccountId?: string;
}

export interface ExecuteMitigationOutput {
  subtaskKey: string;
  success: boolean;
  alreadyExists: boolean;
}

export interface GetMcpConfigSnippetOutput {
  snippet: string;
  endpointUrl: string;
}
