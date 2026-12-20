/**
 * Offline edge-case checks for ShipGuard handlers and utilities.
 *
 * Prerequisites (run from repo root):
 *   npm run build
 *   $env:SHIPGUARD_USE_MOCK_GRAPH = 'true'
 *   $env:SHIPGUARD_MCP_BEARER_TOKEN = '0123456789abcdef'  // test-only value
 *   node scripts/verify-edge-cases.mjs
 *
 * This script never calls a live Atlassian site. Read paths use the deterministic
 * mock provider; the duplicate-guard check stubs the Jira client in memory and
 * exercises only the existing-subtask early return (no Jira write is sent).
 */

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { mcpHandler } = require('../dist/mcp/server');
const { resolver } = require('../dist/resolvers/uiBridge');
const { getTeamworkGraphContext } = require('../dist/services/teamworkGraph');
const { scoreRisk } = require('../dist/services/riskScorer');
const { createMitigationSubtask } = require('../dist/rovo/actions');
const validation = require('../dist/utils/inputValidation');

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function json(res) {
  return JSON.parse(res.body);
}

function request(overrides = {}) {
  return {
    headers: { Authorization: ['Bearer 0123456789abcdef'] },
    body: '{}',
    ...overrides,
  };
}

async function main() {
  const configuredToken = process.env.SHIPGUARD_MCP_BEARER_TOKEN;
  if (configuredToken !== '0123456789abcdef') {
    throw new Error(
      'Set SHIPGUARD_MCP_BEARER_TOKEN=0123456789abcdef for this offline test only'
    );
  }
  if (process.env.SHIPGUARD_USE_MOCK_GRAPH !== 'true') {
    throw new Error('Set SHIPGUARD_USE_MOCK_GRAPH=true');
  }

  let checks = 0;
  const check = async (name, fn) => {
    await fn();
    checks += 1;
    console.log(`ok - ${name}`);
  };

  // ---- MCP protocol/auth/validation -------------------------------------
  await check('MCP rejects missing auth header', async () => {
    const res = await mcpHandler({ headers: {}, body: '{}' });
    assert(res.statusCode === 401, `expected 401, got ${res.statusCode}`);
  });

  await check('MCP rejects malformed bearer header', async () => {
    const res = await mcpHandler(
      request({ headers: { Authorization: 'Bearer  0123456789abcdef' } })
    );
    assert(res.statusCode === 401, `expected 401, got ${res.statusCode}`);
  });

  await check('MCP rejects parse error with -32700', async () => {
    const res = await mcpHandler(request({ body: '{not-json' }));
    assert(res.statusCode === 400, `expected 400, got ${res.statusCode}`);
    assert(json(res).error.code === -32700, 'expected parse error code');
  });

  await check('MCP rejects invalid JSON-RPC envelope with -32600', async () => {
    const res = await mcpHandler(request({ body: '{"jsonrpc":"1.0","method":"initialize","id":1}' }));
    assert(res.statusCode === 400, `expected 400, got ${res.statusCode}`);
    assert(json(res).error.code === -32600, 'expected invalid request code');
  });

  await check('MCP rejects oversized UTF-8 body with 413', async () => {
    const oversized = '{"jsonrpc":"2.0","id":1,"method":"x","params":{"p":"' + 'é'.repeat(60 * 1024) + '"}}';
    const res = await mcpHandler(request({ body: oversized }));
    assert(res.statusCode === 413, `expected 413, got ${res.statusCode}`);
  });

  await check('MCP strips prototype pollution keys', async () => {
    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'shipguard_check_pr_context',
        arguments: {
          issueKey: 'PROJ-101',
          __proto__: { polluted: true },
          constructor: { prototype: { polluted: true } },
        },
      },
    });
    const res = await mcpHandler(request({ body }));
    assert(res.statusCode === 200, `expected 200, got ${res.statusCode}`);
    assert(json(res).result.content[0].text.includes('"score": 20'), 'expected score 20');
    assert(!({}).polluted, 'global prototype was polluted');
  });

  await check('MCP notification without id returns 202 empty body', async () => {
    const res = await mcpHandler(
      request({ body: '{"jsonrpc":"2.0","method":"notifications/initialized"}' })
    );
    assert(res.statusCode === 202, `expected 202, got ${res.statusCode}`);
    assert(res.body === '', 'notification body must be empty');
  });

  await check('MCP initialize returns protocol version', async () => {
    const res = await mcpHandler(
      request({ body: '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' })
    );
    assert(res.statusCode === 200, `expected 200, got ${res.statusCode}`);
    assert(
      json(res).result.protocolVersion === '2024-11-05',
      'unexpected protocol version'
    );
  });

  await check('MCP tools/list returns three strict annotated schemas', async () => {
    const res = await mcpHandler(
      request({ body: '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' })
    );
    const tools = json(res).result.tools;
    assert(tools.length === 3, `expected 3 tools, got ${tools.length}`);
    assert(
      tools.every((tool) => tool.inputSchema.additionalProperties === false),
      'all tool schemas must set additionalProperties=false'
    );
    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
    for (const readOnlyTool of [
      'shipguard_check_pr_context',
      'shipguard_get_blocking_graph',
    ]) {
      const annotations = byName[readOnlyTool].annotations;
      assert(annotations && annotations.readOnlyHint === true, `${readOnlyTool} readOnlyHint`);
      assert(annotations.destructiveHint === false, `${readOnlyTool} destructiveHint`);
      assert(annotations.idempotentHint === true, `${readOnlyTool} idempotentHint`);
      assert(annotations.openWorldHint === false, `${readOnlyTool} openWorldHint`);
    }
    const writeAnnotations = byName.shipguard_trigger_mitigation.annotations;
    assert(writeAnnotations && writeAnnotations.readOnlyHint === false, 'trigger readOnlyHint');
    assert(writeAnnotations.destructiveHint === false, 'trigger destructiveHint');
    assert(writeAnnotations.idempotentHint === true, 'trigger idempotentHint');
  });

  await check('MCP check context returns matrix, warnings, PR summary in mock mode', async () => {
    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'shipguard_check_pr_context',
        arguments: { issueKey: 'PROJ-101' },
      },
    });
    const res = await mcpHandler(request({ body }));
    const payload = JSON.parse(json(res).result.content[0].text);
    assert(payload.score === 20, `expected score 20, got ${payload.score}`);
    assert(payload.tier === 'BLOCKED', `expected BLOCKED, got ${payload.tier}`);
    assert(payload.source === 'mock', 'expected mock source');
    assert(payload.gateChecks.length === 4, 'expected four gate checks');
    assert(
      payload.gateChecks.every((check) =>
        ['PASS', 'FAIL', 'UNAVAILABLE'].includes(check.status)
      ),
      'unexpected gate status value'
    );
    assert(
      payload.warnings.some((warning) => warning.startsWith('MOCK DEMO')),
      'expected MOCK DEMO warning'
    );
    assert(
      typeof payload.prSummaryMarkdown === 'string' &&
        payload.prSummaryMarkdown.includes('### Four-check gate matrix'),
      'expected PR summary markdown'
    );
  });

  await check('MCP rejects invalid issue key with -32602', async () => {
    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'shipguard_check_pr_context',
        arguments: { issueKey: 'bad key' },
      },
    });
    const res = await mcpHandler(request({ body }));
    assert(json(res).error.code === -32602, 'expected invalid params code');
  });

  await check('MCP rejects unknown method with -32601', async () => {
    const res = await mcpHandler(
      request({ body: '{"jsonrpc":"2.0","id":5,"method":"nope","params":{}}' })
    );
    assert(json(res).error.code === -32601, 'expected method not found code');
  });

  // ---- UI resolver contract ---------------------------------------------
  await check('UI resolver rejects context mismatch', async () => {
    let rejected = false;
    try {
      await resolver.functions.getGateAnalysis({
        payload: { issueKey: 'PROJ-101' },
        context: { extension: { issue: { key: 'PROJ-102' } } },
      });
    } catch (err) {
      rejected = /does not match/.test(err.message);
    }
    assert(rejected, 'resolver should reject mismatched issue context');
  });

  await check('UI resolver MCP snippet contains redacted token only', async () => {
    const result = await resolver.functions.getMcpConfigSnippet({
      payload: {},
      context: {},
    });
    assert(
      result.snippet.includes('Bearer <YOUR_SHIPGUARD_MCP_BEARER_TOKEN>'),
      'snippet must contain only a token placeholder'
    );
    assert(
      !result.snippet.includes(configuredToken),
      'snippet must never include the configured token'
    );
  });

  // ---- Risk/graph edge cases --------------------------------------------
  await check('PROJ-101 keeps 20/BLOCKED with 21 linked entities', async () => {
    const graph = await getTeamworkGraphContext('PROJ-101');
    const analysis = scoreRisk(graph);
    assert(graph.workspaceEntities.length === 21, 'expected 21 workspace entities');
    assert(analysis.score === 20 && analysis.tier === 'BLOCKED', 'expected 20/BLOCKED');
    assert(
      analysis.evidence.blockers.filter((b) => b.issue.statusCategory !== 'Done').length === 1,
      'only PROJ-100 should be active'
    );
    assert(analysis.evidence.staleAdrs.length === 1, 'only ADR-014 should be stale');
  });

  await check('mock fixtures cover REVIEW_REQUIRED and SAFE_TO_SHIP tiers', async () => {
    const review = scoreRisk(await getTeamworkGraphContext('PROJ-102'));
    const safe = scoreRisk(await getTeamworkGraphContext('PROJ-103'));
    assert(review.score === 55 && review.tier === 'REVIEW_REQUIRED', 'PROJ-102 tier');
    assert(safe.score === 100 && safe.tier === 'SAFE_TO_SHIP', 'PROJ-103 tier');
    assert(
      review.gateChecks.some((check) => check.status === 'FAIL') &&
        safe.gateChecks.every((check) => check.status === 'PASS'),
      'gate matrix does not match tiers'
    );
  });

  await check('UNAVAILABLE check downgrades SAFE_TO_SHIP to REVIEW_REQUIRED', async () => {
    const graph = await getTeamworkGraphContext('PROJ-103');
    const degraded = {
      ...graph,
      unavailableChecks: ['adrFreshness'],
      warnings: ['Confluence context unavailable; ADR freshness is marked UNAVAILABLE.'],
    };
    const analysis = scoreRisk(degraded);
    assert(analysis.score === 100, 'score should remain 100 when check is skipped');
    assert(analysis.tier === 'REVIEW_REQUIRED', 'UNAVAILABLE must block certification');
    const adrCheck = analysis.gateChecks.find((check) => check.id === 'adrFreshness');
    assert(adrCheck && adrCheck.status === 'UNAVAILABLE', 'ADR check must be UNAVAILABLE');
    assert(
      analysis.prSummaryMarkdown.includes('| ADR freshness | **UNAVAILABLE** |'),
      'PR summary must show UNAVAILABLE check'
    );
  });

  await check('PR summary sanitizes untrusted workspace text', async () => {
    const graph = await getTeamworkGraphContext('PROJ-101');
    const dirty = JSON.parse(JSON.stringify(graph));
    dirty.blockers[0].issue.summary =
      'Bad | cell\n<script>alert(1)</script> ${payload} `tick`';
    const analysis = scoreRisk(dirty);
    const summary = analysis.prSummaryMarkdown;
    assert(!summary.includes('<script>'), 'raw HTML must be escaped');
    assert(!summary.includes('${payload}'), 'template marker must be neutralized');
    assert(!summary.includes('`tick`'), 'backtick must be neutralized');
    assert(
      summary.includes('Bad | cell \\<script\\>'),
      'markdown special characters must be escaped on one collapsed line'
    );
    assert(
      summary.includes('&#x24;{payload}') && summary.includes('&#x60;tick&#x60;'),
      'template markers and backticks must be neutralized'
    );
  });

  await check('risk scorer clamps at 0 for extreme deductions', async () => {
    const graph = await getTeamworkGraphContext('PROJ-101');
    const extreme = {
      ...graph,
      blockers: [...graph.blockers, ...graph.blockers, ...graph.blockers],
    };
    const analysis = scoreRisk(extreme);
    assert(analysis.score === 0, `expected score 0, got ${analysis.score}`);
    assert(analysis.tier === 'BLOCKED', `expected BLOCKED, got ${analysis.tier}`);
  });

  await check('mitigation duplicate guard returns existing subtask without creating', async () => {
    const api = require('@forge/api');
    // TypeScript compiles `import API from '@forge/api'` to `api_1.default`,
    // so the stub must replace the default export's asApp.
    const originalAsApp = api.default.asApp;
    let calls = 0;
    api.default.asApp = () => ({
      requestJira: async () => {
        calls += 1;
        if (calls > 1) {
          throw new Error('unexpected second Jira request');
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: '10001',
            key: 'PROJ-101',
            fields: {
              project: { key: 'PROJ' },
              subtasks: [
                {
                  key: 'PROJ-250',
                  fields: {
                    summary:
                      '  resolve   OR close blocking issue PROJ-100 before shipping ',
                  },
                },
              ],
            },
          }),
        };
      },
    });
    try {
      const result = await createMitigationSubtask({
        parentIssueKey: 'PROJ-101',
        summary: 'Resolve or close blocking issue PROJ-100 before shipping',
        ownerAccountId: '5f1a2b3c4d5e6f7a8b9c0d4f',
      });
      assert(calls === 1, `expected one parent lookup, got ${calls}`);
      assert(result.alreadyExists === true, 'expected alreadyExists=true');
      assert(result.subtaskKey === 'PROJ-250', 'expected existing subtask key');
      assert(result.success === true, 'expected success=true');
    } finally {
      api.default.asApp = originalAsApp;
    }
  });

  // ---- Input validation --------------------------------------------------
  await check('validators reject unsafe values', async () => {
    assert(!validation.validateIssueKey('PROJ-101; DROP').valid, 'issue key injection');
    assert(!validation.validateAccountId('bad id!').valid, 'account ID injection');
    assert(!validation.validateSummary('line\nbreak').valid, 'multiline summary');
    assert(!validation.validateSummary('a'.repeat(256)).valid, 'overlong summary');
    assert(validation.toSafeHttpsUrl('http://example.com') === '', 'non-HTTPS URL');
    assert(
      validation.toSafeHttpsUrl('https://user:pass@example.com') === '',
      'credentialed URL'
    );
  });

  await check('sanitizeUntrustedText strips bidi/control/template markers', async () => {
    const sanitized = validation.sanitizeUntrustedText(
      'safe\u202E${evil}`text\u0000'
    );
    assert(!sanitized.includes('\u202E'), 'bidi override not stripped');
    assert(!sanitized.includes('${'), 'template marker not neutralized');
    assert(!sanitized.includes('`'), 'backtick not neutralized');
    assert(!sanitized.includes('\u0000'), 'control char not stripped');
  });

  await check('sanitizeObject strips nested pollution keys', async () => {
    const source = JSON.parse(
      '{"ok":1,"__proto__":{"x":1},"nested":{"constructor":1,"prototype":1,"value":2}}'
    );
    const cleaned = validation.sanitizeObject(source);
    assert(Object.prototype.hasOwnProperty.call(cleaned, '__proto__') === false, 'top-level pollution key retained');
    assert(Object.prototype.hasOwnProperty.call(cleaned.nested, 'constructor') === false, 'nested pollution key retained');
    assert(Object.prototype.hasOwnProperty.call(cleaned.nested, 'prototype') === false, 'nested prototype key retained');
    assert(cleaned.nested.value === 2, 'safe nested value lost');
  });

  console.log(`\nEdge-case checks passed: ${checks}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
