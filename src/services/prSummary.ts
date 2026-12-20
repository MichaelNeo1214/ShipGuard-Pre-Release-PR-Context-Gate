import {
  GateAnalysisResult,
  GateCheck,
  MitigationStep,
  RiskTier,
  SignalScore,
} from '../types/shipguard';
import { sanitizeUntrustedText } from '../utils/inputValidation';

/**
 * Deterministic, sanitized Markdown for a pull-request or release description.
 *
 * Deliberately excludes timestamps so the same gate input always produces the
 * same summary. All workspace text is sanitized before it is escaped for
 * Markdown, preventing table break-out, link injection, and template markers.
 */

const MAX_CELL_LENGTH = 320;
const MAX_INLINE_LENGTH = 500;

function collapse(value: string): string {
  return String(sanitizeUntrustedText(value))
    .replace(/\r\n?/g, ' ')
    .replace(/[\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function escapeInline(value: string): string {
  return collapse(value)
    .replace(/([\\`*_[\]<>])/g, '\\$1')
    .slice(0, MAX_INLINE_LENGTH);
}

function escapeCell(value: string): string {
  return collapse(value)
    .replace(/([\\`*_[\]<>|])/g, '\\$1')
    .slice(0, MAX_CELL_LENGTH);
}

function sourceLabel(source: 'mock' | 'live'): string {
  return source === 'mock' ? 'MOCK DEMO' : 'LIVE WORKSPACE';
}

function tierLine(tier: RiskTier): string {
  if (tier === 'SAFE_TO_SHIP') return 'SAFE TO SHIP';
  if (tier === 'REVIEW_REQUIRED') return 'REVIEW REQUIRED';
  return 'BLOCKED';
}

function checkRow(check: GateCheck): string {
  return `| ${escapeCell(check.label)} | **${check.status}** | ${escapeCell(
    check.detail
  )} |`;
}

function signalLines(signal: SignalScore): string[] {
  const lines = [
    `- **${signal.signal}** (${signal.points} pts): ${escapeInline(
      signal.reason
    )}`,
  ];
  for (const item of signal.evidence) {
    lines.push(`  - ${escapeInline(item)}`);
  }
  return lines;
}

function mitigationLine(
  mitigation: MitigationStep,
  index: number
): string {
  const owner = mitigation.ownerAccountId
    ? `owner: \`${escapeInline(mitigation.ownerAccountId)}\``
    : 'owner: unassigned';
  const refs: string[] = [];
  if (mitigation.jiraKey) refs.push(`Jira \`${escapeInline(mitigation.jiraKey)}\``);
  if (mitigation.confluencePageId) {
    refs.push(`Confluence \`${escapeInline(mitigation.confluencePageId)}\``);
  }
  const citation = refs.length > 0 ? ` (${refs.join(', ')})` : '';
  return `${index + 1}. ${escapeInline(mitigation.step)} — ${owner}${citation}`;
}

export function buildPrSummaryMarkdown(
  analysis: Omit<GateAnalysisResult, 'prSummaryMarkdown'>
): string {
  const lines: string[] = [
    `## ShipGuard Pre-Release Gate: ${escapeInline(analysis.issueKey)}`,
    '',
    `**Verdict:** ${tierLine(analysis.tier)} · **Score:** ${analysis.score}/100 · **Source:** ${sourceLabel(
      analysis.source
    )}`,
    '',
    '### Four-check gate matrix',
    '',
    '| Gate check | Status | Evidence |',
    '| --- | --- | --- |',
  ];

  for (const check of analysis.gateChecks) {
    lines.push(checkRow(check));
  }

  lines.push('', '### Risk signals', '');
  if (analysis.breakdown.signals.length === 0) {
    lines.push('No risk signals detected.');
  } else {
    for (const signal of analysis.breakdown.signals) {
      lines.push(...signalLines(signal));
    }
  }

  if (analysis.warnings.length > 0) {
    lines.push('', '### Context warnings', '');
    for (const warning of [...analysis.warnings].sort()) {
      lines.push(`- ${escapeInline(warning)}`);
    }
  }

  lines.push('', '### Required mitigations', '');
  if (analysis.mitigations.length === 0) {
    lines.push('No mitigations required.');
  } else {
    analysis.mitigations.forEach((mitigation, index) => {
      lines.push(mitigationLine(mitigation, index));
    });
  }

  lines.push(
    '',
    '_Generated deterministically by ShipGuard from linked Jira and Confluence context. Review the cited evidence before shipping._'
  );

  return lines.join('\n');
}
