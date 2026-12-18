/**
 * ShipGuard configuration constants.
 *
 * All tenant-specific values are bound to environment variables and set via
 * `forge variables set <KEY> <VALUE>`. Do not hardcode tenant values here.
 */

/**
 * Deterministic mock mode is enabled only by the exact value "true".
 * Any other value (false, typo, unset) uses live Jira/Confluence REST mode.
 * There is no silent fallback to mock data when live mode is configured.
 */
export const SHIPGUARD_USE_MOCK_GRAPH =
  process.env.SHIPGUARD_USE_MOCK_GRAPH === 'true';

export const SHIPGUARD_MCP_BEARER_TOKEN =
  process.env.SHIPGUARD_MCP_BEARER_TOKEN ?? '';

/**
 * Public webtrigger URL used to render the IDE MCP config snippet.
 * Optional: falls back to a placeholder when not configured.
 */
export const SHIPGUARD_MCP_ENDPOINT_URL =
  process.env.SHIPGUARD_MCP_ENDPOINT_URL ?? '<YOUR_MCP_WEBTRIGGER_URL>';

export const SHIPGUARD_JIRA_BASE_URL =
  process.env.SHIPGUARD_JIRA_BASE_URL ?? '';

export const SHIPGUARD_CONFLUENCE_BASE_URL =
  process.env.SHIPGUARD_CONFLUENCE_BASE_URL ?? '';

export const RISK_WEIGHTS: Readonly<Record<string, number>> = {
  ACTIVE_BLOCKER: -35,
  STALE_ADR: -20,
  RECENT_COMPONENT_INCIDENT: -25,
  MISSING_OWNER_SIGN_OFF: -20,
} as const;

export const SCORE_SAFE_TO_SHIP_MIN = 80;
export const SCORE_REVIEW_REQUIRED_MIN = 50;

export const MAX_CONFIDENCE_SCORE = 100;
export const MIN_CONFIDENCE_SCORE = 0;

export const STALE_ADR_AGE_DAYS = 30;
export const RECENT_INCIDENT_AGE_DAYS = 90;

export const MCP_PROTOCOL_VERSION = '2024-11-05';

/**
 * Minimum length for the MCP bearer token. Tokens shorter than this are
 * rejected to prevent weak/empty token fail-open conditions.
 */
export const MCP_MIN_BEARER_TOKEN_LENGTH = 16;

/**
 * Maximum JSON-RPC request body size in bytes to prevent DoS via oversized payloads.
 */
export const MCP_MAX_REQUEST_BODY_BYTES = 100 * 1024; // 100 KB

/**
 * Per-request timeout for upstream Jira/Confluence REST calls.
 */
export const UPSTREAM_REQUEST_TIMEOUT_MS = 10000;
