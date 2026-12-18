/**
 * ShipGuard input validation utilities.
 * All external inputs (MCP tool args, Rovo action inputs, UI resolver payloads)
 * must pass through these validators before being interpolated into REST URLs,
 * JQL/CQL queries, or Jira API mutation bodies.
 */

import {
  JIRA_ISSUE_KEY_REGEX,
  JIRA_PROJECT_KEY_REGEX,
  ACCOUNT_ID_REGEX,
  MAX_SUMMARY_LENGTH,
  ValidatedIssueKey,
  ValidatedAccountId,
  SanitizedText,
  ValidationResult,
} from '../types/shipguard';

/**
 * Prototype pollution key set. These keys are stripped from any parsed JSON
 * object to prevent __proto__ / constructor / prototype injection.
 */
const POLLUTED_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

/**
 * Maximum recursion depth for parsed JSON sanitization. Prevents stack
 * exhaustion from deeply nested payloads.
 */
const MAX_SANITIZE_DEPTH = 32;

/**
 * Unicode bidi control characters, zero-width characters, and line/paragraph
 * separators that can spoof displayed text or break line-oriented output.
 */
const UNSAFE_UNICODE_REGEX =
  /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u2028\u2029]/;

/**
 * Sanitizes a parsed JSON object value recursively. Depth is capped so deeply
 * nested JSON cannot exhaust the call stack.
 */
function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > MAX_SANITIZE_DEPTH) {
    return null;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }
  if (value !== null && typeof value === 'object') {
    return sanitizeObjectAtDepth(value as Record<string, unknown>, depth + 1);
  }
  return value;
}

function sanitizeObjectAtDepth(
  obj: Record<string, unknown>,
  depth: number
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (POLLUTED_KEYS.has(key)) {
      continue; // strip prototype pollution keys
    }
    result[key] = sanitizeValue(value, depth);
  }
  return result;
}

/**
 * Sanitizes a parsed JSON object by removing prototype pollution keys
 * recursively. Returns a safe object suitable for use in API calls.
 */
export function sanitizeObject<T extends Record<string, unknown>>(
  obj: T
): T {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    return obj;
  }
  return sanitizeObjectAtDepth(obj, 0) as T;
}

/**
 * Validates a Jira issue key against the strict regex pattern.
 * Returns a branded ValidatedIssueKey on success.
 */
export function validateIssueKey(
  key: unknown
): ValidationResult<ValidatedIssueKey> {
  if (typeof key !== 'string') {
    return { valid: false, error: 'issueKey must be a string' };
  }
  if (!JIRA_ISSUE_KEY_REGEX.test(key)) {
    return {
      valid: false,
      error: 'issueKey must match pattern PROJECT-123 (uppercase project key, hyphen, digits)',
    };
  }
  return { valid: true, value: key as ValidatedIssueKey };
}

/**
 * Validates an Atlassian account ID format.
 */
export function validateAccountId(
  id: unknown
): ValidationResult<ValidatedAccountId> {
  if (typeof id !== 'string') {
    return { valid: false, error: 'ownerAccountId must be a string' };
  }
  if (!ACCOUNT_ID_REGEX.test(id)) {
    return {
      valid: false,
      error: 'ownerAccountId must be 5-128 alphanumeric chars, colon, underscore, or hyphen',
    };
  }
  return { valid: true, value: id as ValidatedAccountId };
}

/**
 * Validates and caps a summary string to MAX_SUMMARY_LENGTH.
 */
export function validateSummary(
  summary: unknown
): ValidationResult<string> {
  if (typeof summary !== 'string') {
    return { valid: false, error: 'summary must be a string' };
  }
  const trimmed = summary.trim();
  if (trimmed.length === 0) {
    return { valid: false, error: 'summary must not be empty' };
  }
  if (/[\r\n\t\x00-\x1f\x7f]/.test(trimmed) || UNSAFE_UNICODE_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'summary must be a single line without control or bidi characters',
    };
  }
  if (trimmed.length > MAX_SUMMARY_LENGTH) {
    return {
      valid: false,
      error: `summary must not exceed ${MAX_SUMMARY_LENGTH} characters`,
    };
  }
  return { valid: true, value: trimmed };
}

/**
 * Sanitizes untrusted text from Jira/Confluence sources.
 * - Strips C0/C1 control characters (except \n, \r, \t)
 * - Strips Unicode bidi overrides, zero-width characters, and line separators
 * - Escapes backticks and dollar-brace sequences to neutralize template injection
 * - Truncates to 10,000 chars to prevent oversized payload injection
 */
export function sanitizeUntrustedText(text: unknown): SanitizedText {
  if (typeof text !== 'string') {
    return '' as SanitizedText;
  }

  let sanitized = text
    // Strip control characters except newline, carriage return, tab
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '')
    // Strip bidi controls, zero-width characters, and line/paragraph separators
    .replace(
      /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u2028\u2029]/g,
      ''
    )
    // Neutralize template literal injection markers
    .replace(/\$\{/g, '&#x24;{')
    .replace(/`/g, '&#x60;')
    // Truncate to prevent oversized payload injection
    .slice(0, 10000);

  return sanitized as SanitizedText;
}

/**
 * Validates and returns a normalized HTTPS URL, or an empty string when the
 * value is not a plain HTTPS URL without credentials or whitespace.
 */
export function toSafeHttpsUrl(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  const trimmed = value.trim();
  if (!trimmed || /[\u0000-\u001f\u007f\s]/.test(trimmed)) {
    return '';
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password
    ) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

/**
 * Validates and normalizes an HTTPS base URL. Rejects query strings and
 * fragments and removes trailing slash characters.
 */
export function normalizeHttpsBaseUrl(value: unknown): string {
  const safe = toSafeHttpsUrl(value);
  if (!safe) {
    return '';
  }
  const parsed = new URL(safe);
  if (parsed.search || parsed.hash) {
    return '';
  }
  return safe.replace(/\/+$/, '');
}

/**
 * Validates and sanitizes an issue key before interpolating into URLs or JQL.
 * Throws if invalid — callers must handle.
 */
export function requireValidIssueKey(key: unknown): ValidatedIssueKey {
  const result = validateIssueKey(key);
  if (!result.valid || !result.value) {
    throw new Error(result.error ?? 'Invalid issue key');
  }
  return result.value;
}

/**
 * Validates a Jira project key before interpolating it into REST URLs.
 */
export function requireValidProjectKey(key: unknown): string {
  if (typeof key !== 'string' || !JIRA_PROJECT_KEY_REGEX.test(key)) {
    throw new Error('Invalid project key');
  }
  return key;
}
