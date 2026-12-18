/**
 * Structured, non-PII audit logging for ShipGuard operations.
 * Only static action names, outcomes, status codes, and error categories are
 * logged. Never pass tokens, headers, ticket text, issue keys, account IDs,
 * display names, emails, or raw provider responses to this helper.
 */

export type AuditSurface = 'mcp' | 'rovo' | 'ui';

export type AuditOutcome = 'success' | 'failure' | 'rejected';

export interface AuditEvent {
  surface: AuditSurface;
  action: string;
  tool?: string;
  outcome: AuditOutcome;
  statusCode?: number;
  errorCategory?: string;
}

export function logAudit(event: AuditEvent): void {
  try {
    console.info(
      JSON.stringify({
        component: 'shipguard',
        timestamp: new Date().toISOString(),
        ...event,
      })
    );
  } catch {
    // Logging must never break a request or expose its payload.
  }
}
