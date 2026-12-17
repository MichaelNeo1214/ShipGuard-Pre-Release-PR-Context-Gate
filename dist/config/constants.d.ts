/**
 * ShipGuard configuration constants.
 *
 * All tenant-specific values are bound to environment variables and set via
 * `forge variables set <KEY> <VALUE>`. Do not hardcode tenant values here.
 */
export declare const SHIPGUARD_USE_MOCK_GRAPH: boolean;
export declare const SHIPGUARD_TEAMWORK_GRAPH_ENDPOINT: string;
export declare const SHIPGUARD_MCP_BEARER_TOKEN: string;
export declare const SHIPGUARD_JIRA_BASE_URL: string;
export declare const SHIPGUARD_CONFLUENCE_BASE_URL: string;
export declare const RISK_WEIGHTS: Readonly<Record<string, number>>;
export declare const SCORE_SAFE_TO_SHIP_MIN = 80;
export declare const SCORE_REVIEW_REQUIRED_MIN = 50;
export declare const MAX_CONFIDENCE_SCORE = 100;
export declare const MIN_CONFIDENCE_SCORE = 0;
export declare const STALE_ADR_AGE_DAYS = 30;
export declare const RECENT_INCIDENT_AGE_DAYS = 90;
export declare const MCP_ENDPOINT_PATH = "/mcp";
export declare const MCP_PROTOCOL_VERSION = "2024-11-05";
/**
 * Minimum length for the MCP bearer token. Tokens shorter than this are
 * rejected to prevent weak/empty token fail-open conditions.
 */
export declare const MCP_MIN_BEARER_TOKEN_LENGTH = 16;
/**
 * Maximum JSON-RPC request body size in bytes to prevent DoS via oversized payloads.
 */
export declare const MCP_MAX_REQUEST_BODY_BYTES: number;
