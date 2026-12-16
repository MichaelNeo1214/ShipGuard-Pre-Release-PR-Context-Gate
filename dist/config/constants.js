"use strict";
/**
 * ShipGuard configuration constants.
 *
 * All tenant-specific values are bound to environment variables and set via
 * `forge variables set <KEY> <VALUE>`. Do not hardcode tenant values here.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MCP_PROTOCOL_VERSION = exports.MCP_ENDPOINT_PATH = exports.RECENT_INCIDENT_AGE_DAYS = exports.STALE_ADR_AGE_DAYS = exports.MIN_CONFIDENCE_SCORE = exports.MAX_CONFIDENCE_SCORE = exports.SCORE_REVIEW_REQUIRED_MIN = exports.SCORE_SAFE_TO_SHIP_MIN = exports.RISK_WEIGHTS = exports.SHIPGUARD_CONFLUENCE_BASE_URL = exports.SHIPGUARD_JIRA_BASE_URL = exports.SHIPGUARD_MCP_BEARER_TOKEN = exports.SHIPGUARD_TEAMWORK_GRAPH_ENDPOINT = exports.SHIPGUARD_USE_MOCK_GRAPH = void 0;
exports.SHIPGUARD_USE_MOCK_GRAPH = process.env.SHIPGUARD_USE_MOCK_GRAPH === 'true';
exports.SHIPGUARD_TEAMWORK_GRAPH_ENDPOINT = process.env.SHIPGUARD_TEAMWORK_GRAPH_ENDPOINT ??
    'https://api.atlassian.com/teamwork/graph';
exports.SHIPGUARD_MCP_BEARER_TOKEN = process.env.SHIPGUARD_MCP_BEARER_TOKEN ?? '';
exports.SHIPGUARD_JIRA_BASE_URL = process.env.SHIPGUARD_JIRA_BASE_URL ?? '';
exports.SHIPGUARD_CONFLUENCE_BASE_URL = process.env.SHIPGUARD_CONFLUENCE_BASE_URL ?? '';
exports.RISK_WEIGHTS = {
    ACTIVE_BLOCKER: -35,
    STALE_ADR: -20,
    RECENT_COMPONENT_INCIDENT: -25,
    MISSING_OWNER_SIGN_OFF: -20,
};
exports.SCORE_SAFE_TO_SHIP_MIN = 80;
exports.SCORE_REVIEW_REQUIRED_MIN = 50;
exports.MAX_CONFIDENCE_SCORE = 100;
exports.MIN_CONFIDENCE_SCORE = 0;
exports.STALE_ADR_AGE_DAYS = 30;
exports.RECENT_INCIDENT_AGE_DAYS = 90;
exports.MCP_ENDPOINT_PATH = '/mcp';
exports.MCP_PROTOCOL_VERSION = '2024-11-05';
