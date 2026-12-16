/**
 * ShipGuard backend index.
 * Re-exports all Forge function handlers and the UI resolver definitions
 * consumed by Member 2's Forge UI Kit frontend.
 */

export {
  analyzeReleaseReadiness,
  postGateReportToJira,
  createMitigationSubtask,
} from './rovo/actions';

export { mcpHandler } from './mcp/server';

export { uiResolver } from './resolvers/uiBridge';
