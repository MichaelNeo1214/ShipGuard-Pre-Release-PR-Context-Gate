/**
 * Offline edge-case checks for ShipGuard handlers and utilities.
 *
 * Prerequisites (run from repo root):
 *   npm run build
 *   $env:SHIPGUARD_USE_MOCK_GRAPH = 'true'
 *   $env:SHIPGUARD_MCP_BEARER_TOKEN = '0123456789abcdef'  // test-only value
 *   node scripts/verify-edge-cases.mjs
 *
 * This script never calls a live Atlassian site. Jira/Confluence writes are not
 * exercised; read paths use the deterministic mock provider.
 */

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { mcpHandler } = require('../dist/mcp/server');
const { resolver } = require('../dist/resolvers/uiBridge');
const { getTeamworkGraphContext } = require('../dist/services/teamworkGraph');
const { scoreRisk } = require('../dist/services/riskScorer');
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

  await check('MCP tools/list returns three strict schemas', async () => {
    const res = await mcpHandler(
      request({ body: '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' })
    );
    const tools = json(res).result.tools;
    assert(tools.length === 3, `expected 3 tools, got ${tools.length}`);
    assert(
      tools.every((tool) => tool.inputSchema.additionalProperties === false),
      'all tool schemas must set additionalProperties=false'
    );
  });

  await check('MCP check context returns 20/BLOCKED in mock mode', async () => {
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
  await check('PROJ-101 keeps 20/BLOCKED with 20 linked entities', async () => {
    const graph = await getTeamworkGraphContext('PROJ-101');
    const analysis = scoreRisk(graph);
    assert(graph.workspaceEntities.length === 20, 'expected 20 workspace entities');
    assert(analysis.score === 20 && analysis.tier === 'BLOCKED', 'expected 20/BLOCKED');
    assert(
      analysis.evidence.blockers.filter((b) => b.issue.statusCategory !== 'Done').length === 1,
      'only PROJ-100 should be active'
    );
    assert(analysis.evidence.staleAdrs.length === 1, 'only ADR-014 should be stale');
  });

  await check('risk scorer clamps at 0 for extreme deductions', async () => {
    const graph = await getTeamworkGraphContext('PROJ-108');
    const analysis = scoreRisk(graph);
    assert(analysis.score >= 0 && analysis.score <= 100, 'score must stay within 0-100');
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
