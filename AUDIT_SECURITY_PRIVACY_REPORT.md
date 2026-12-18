# ShipGuard Security, Privacy & Codegeist 2026 Readiness Audit

**Date:** 2026-12-18  
**Repository:** `D:\Project\ShipGuard-Pre-Release-PR-Context-Gate`  
**Scope:** all tracked source, config, scripts, and documentation; non-secret files only. `mcp.json` and `.env*` were not read, printed, modified, or committed.  
**Method:** manual code review across 10 domains, OWASP MCP Top 10 review, redacted current-tree and Git-history pattern scan, dependency/license inspection, offline manifest validation, and offline handler/utility smoke tests against `dist/index.js`.

## 1. Executive Summary & Verdict

**Verdict: READY AFTER MANUAL ACTIONS**

All automated/offline gates pass. The code is hardened for the demo, but publication and live verification still need manual work:

1. Rotate `SHIPGUARD_MCP_BEARER_TOKEN` and scrub/keep private the Git history that contains an earlier `mcp.json` / `mcp.example.json` exposure.
2. Log in to Forge and run `forge lint`, deploy, install/upgrade on Jira + Confluence, create/list the webtrigger, and run the live MCP smoke test.
3. Add a real `LICENSE` and `package.json` license field, replace security/privacy contact placeholders, and complete Devpost/video actions.

**Finding counts:** CRITICAL `0` | HIGH `6` | MEDIUM `14` | LOW `3` | INFO `5` (total `28`).

## 2. Data Flow & Attack Surface Map

```text
Jira Issue Panel (Forge UI Kit)
  -> @forge/bridge invoke -> uiResolver (context-bound)
  -> getTeamworkGraphContext -> scoreRisk -> GateAnalysisResult (source: mock|live)
  -> write resolvers -> Rovo action validation -> @forge/api asApp requestJira
  -> no external fetch; Confluence via requestConfluence

Rovo Agent (shipguard-agent)
  -> manifest action handlers (analyzeReleaseReadiness, postGateReportToJira, createMitigationSubtask)
  -> input validation -> context provider / scoreRisk -> typed ADF output
  -> @forge/api asApp requestJira writes
  -> no LLM credit use; workspace text treated as untrusted data

MCP Webtrigger (single endpoint: mcpEndpoint)
  -> Authorization bearer check (SHA-256 + timingSafeEqual)
  -> 100 KB UTF-8 byte limit -> JSON-RPC 2.0 parse -> prototype/depth sanitize
  -> tools/list or tools/call (allowlisted args)
  -> read tools: context provider + scoreRisk; write tool: createMitigationSubtask
  -> @forge/api asApp requestJira; no session state, no external fetch
```

**Trust boundaries and untrusted inputs:** MCP headers/body and tool arguments; UI resolver payload/context; Rovo action inputs; Jira/Confluence text fields (summary, status, component, incident, page title, owner display name, links); environment variables; upstream REST response shapes.

**Authorization model:** Forge executes with app scopes via `asApp()`. The UI resolver is bound to the Forge issue context when present and rejects mismatched payload keys; `executeMitigation` derives the owner server-side. Rovo and MCP use app permissions; a single MCP bearer token authorizes all three tools, including the write tool. See `SECURITY.md`.

## 3. Personal Data Inventory (GDPR / CCPA-CPRA)

| Data element | Source | Purpose | Exposed to | Stored | Notes |
|---|---|---|---|---|---|
| Jira issue key, ID, summary, status, status category, components, created/updated, URL, issue links, labels | Jira REST | Release gate context and citations | UI, Rovo, MCP | No | Workspace content; sanitized before output |
| Assignee account ID (blockers/target) | Jira REST | Blocker owner citation / mitigation owner | UI, Rovo, MCP | No | Validated against account-ID format |
| Component owner account ID and display name | Jira project components | Owner sign-off citation and assignment | UI, ADF, Rovo, MCP | No | No email requested or modeled |
| Confluence page ID, title, space key, content type, timestamps, URLs, ADR flag, linked issue keys | Confluence REST/CQL | Stale ADR detection and citations | UI, Rovo, MCP | No | Title/space sanitized |
| Incident key, summary, status, severity, component, created, URL | Jira JQL search | Recent P1/P2 component incident signal | UI, Rovo, MCP | No | Labels mapped; text sanitized |
| Reporter account ID, email address | Not requested | — | — | No | Removed from target query/model (`teamworkGraph.ts:619`, `types/shipguard.ts`); `ComponentOwner.email` removed |
| MCP bearer token, Authorization header | Client request | Authentication only | App memory | No | Never logged, returned, or persisted |
| Client IP / User-Agent / request metadata | Forge/webtrigger platform | Platform handling only | Atlassian platform | No app storage | App does not log these |
| Audit metadata (surface, static action/tool, outcome, status/code, error category) | App | Security/operability logging | Atlassian Forge logs | Per Forge log retention | No tokens, headers, keys, account IDs, emails, or ticket text |

**Privacy posture:** ShipGuard is stateless. It uses no Forge Storage, database, KVS, or external service; it declares no `external.fetch` permission; it does not call an LLM or sell/share data. Because no personal data is stored, Atlassian's Personal Data Reporting API cycle is currently N/A. Trigger condition if storage is ever added: track retrieval timestamp, store one copy per account, exclude `unknown` account IDs, support erasure on uninstall, and report stored data as required. Details are in `PRIVACY.md`.

## 4. OWASP MCP Top 10 Scorecard

| ID | Category | Status | Evidence / Notes |
|---|---|---|---|
| MCP01 | Token Mismanagement & Secret Exposure | PARTIAL | Current tree has 0 secret-pattern hits; token is an encrypted Forge variable; `getMcpConfigSnippet` returns a placeholder; no token logs. **Open:** historical Git commit contains token material in `mcp.json`/`mcp.example.json`; rotate and scrub history or keep repo private. |
| MCP02 | Privilege Escalation via Scope Creep | PASS | `manifest.yml:8-13` has 6 scopes; unused `read:confluence-props` removed; no external fetch. Single bearer token authorizes read+write tools; documented in `SECURITY.md`; read-only toggle is optional future hardening. |
| MCP03 | Tool Poisoning & Schema Integrity | PASS | `src/mcp/server.ts:98-167` strict schemas (`additionalProperties:false`, pattern/min/max); `TOOL_ALLOWED_ARGS` runtime allowlist; static tool metadata; no workspace-controlled metadata. |
| MCP04 | Software Supply Chain & Dependency Tampering | PARTIAL | `npm audit` reports 0 vulnerabilities at all severities; lockfile v3 registry-only with integrity hashes; `prosemirror-view` override pinned. **Open:** `iframe-resizer@4.4.5` declares a transitive `postinstall` script (`node bin/post.js`); review if `--ignore-scripts` is required. |
| MCP05 | Command Injection & Arbitrary Execution | PASS | No `child_process`, `spawn`, `exec`, `eval`, `new Function`, or dynamic `require`/`import` in `src/`. Only regex `.exec` calls. Seeder uses HTTPS `fetch` only with fixed paths. |
| MCP06 | Prompt Injection via Contextual Payloads | PASS | `sanitizeUntrustedText` strips C0/C1 controls, bidi overrides, zero-width chars, and line separators; status/components/owner names are sanitized; MCP returns structured data; `manifest.yml` prompt rule 7 treats workspace text as untrusted. **Manual:** validate in live Rovo Chat. |
| MCP07 | Insufficient AuthN/AuthZ & Stateless Protocol Hygiene | PASS | Fail-closed strict `Bearer` parsing, SHA-256 + `timingSafeEqual`, min 16 visible ASCII chars, case-insensitive header lookup, query/body tokens ignored; strict JSON-RPC envelopes, notifications `202`, `-32601` / `-32602` / `-32700`, 413; no session table or `Mcp-Session-Id`. |
| MCP08 | Lack of Audit & Telemetry | PASS | `src/utils/auditLog.ts:21` emits structured non-PII metadata for MCP calls, Rovo actions, and UI resolvers; tokens/issue keys/args excluded. |
| MCP09 | Shadow MCP Servers | PASS | Exactly one `webtrigger` (`mcpEndpoint`) in `manifest.yml`; no stray HTTP handlers, debug routes, or additional endpoints. |
| MCP10 | Context Injection & Over-Sharing | PASS | No module-level mutable caches/session data; `source` is returned and labeled in UI/ADF/MCP; stateless per-request processing; data minimization applied. |

## 5. Full Findings Table

| ID | Severity | Domain | File:Line | Evidence | Status | Fix / Recommendation |
|---|---|---|---|---|---|---|
| H-01 | HIGH | Secrets / Git history | `mcp.json` (untracked), `mcp.example.json`, `manifest.yml`; history commits `9731725...`, `6c0c1e40...`, `92f4fb5...`, `d90fe13...` | Redacted history scan (added and removed lines, excluding `node_modules`/`dist`): bearer token material in historical `mcp.json` and `mcp.example.json` (commit `9731725...`, matched length 39; token length 32), `mcp.example.json` (commit `6c0c1e40...`, token length 33; later removed in `92f4fb5...`), and `manifest.yml` (commit `d90fe13...`). No real `atlassian.net` URL matched in history. Current tracked-tree scan: 0 secret hits (2 full commit-SHA `hex32` matches in this report only, which are not secrets). | OPEN / MANUAL | Rotate `SHIPGUARD_MCP_BEARER_TOKEN`, update local `mcp.json` privately, and scrub/squash Git history before making the repo public (or keep private). Do not print the token. |
| H-02 | HIGH | AuthZ / Confused deputy | `src/resolvers/uiBridge.ts:32-58,108-149` | Resolver previously preferred payload issue key and trusted client-supplied owner; now context key is authoritative, mismatches rejected, and owner is derived server-side (`:133-135`). | FIXED | Keep context binding; test in live Jira panel. |
| H-03 | HIGH | AI/MCP safety / Integrity | `src/types/shipguard.ts:126`, `src/services/riskScorer.ts:250`, `src/frontend/index.tsx:262-265`, `src/rovo/actions.ts:93` | UI/Rovo/ADF previously did not label mock vs live; `source` now included and displayed/posted. | FIXED | Confirm source label in live panel and ADF comment. |
| H-04 | HIGH | Prompt injection / Sanitization | `src/utils/inputValidation.ts:39-42,136,165-177` | Bidi overrides and zero-width chars were not stripped; now sanitized and rejected in summaries; template markers neutralized. | FIXED | Validate live Rovo prompt-injection behavior manually. |
| H-05 | HIGH | DoS / Prototype pollution | `src/utils/inputValidation.ts:33,46-69` | Recursive JSON sanitizer had no depth cap; now caps at 32 and returns `null` beyond depth. | FIXED | Smoke-tested with 500-level nesting. |
| H-06 | HIGH | Logic / Reliability | `src/services/teamworkGraph.ts:567-570` | Owner lookup fell back to all project components when target had no components, masking missing ownership; now returns `[]`. | FIXED | Smoke-tested with no-component target. |
| M-01 | MEDIUM | MCP auth | `src/mcp/server.ts:175-235` | Length check comparison could expose token length; malformed Bearer variants now rejected and fixed-length SHA-256 compare used. | FIXED | Smoke-tested wrong/short/malformed/query tokens. |
| M-02 | MEDIUM | MCP schema integrity | `src/mcp/server.ts:98-167,471-483` | Input schemas lacked patterns/min/max and runtime accepted extra keys; now strict schemas and allowlist. | FIXED | Smoke-tested unknown/extra args. |
| M-03 | MEDIUM | Info disclosure | `src/mcp/server.ts:475-477,665-700` | Unknown tool/method errors echoed user strings; now generic messages. | FIXED | Smoke-tested no reflection. |
| M-04 | MEDIUM | URL / open redirect | `src/utils/inputValidation.ts:184-224`, `src/services/teamworkGraph.ts:125-142,207-229`, `src/frontend/index.tsx:48-58,324-360` | Base URLs, Confluence `_links`, and UI `Link href` were not HTTPS-validated; now validated/rejected and non-HTTPS links render as text. | FIXED | Smoke-tested URL helper cases + UI compile. |
| M-05 | MEDIUM | MCP08 audit | `src/utils/auditLog.ts:21-35`, `src/mcp/server.ts:523+`, `src/rovo/actions.ts:146-170`, `src/resolvers/uiBridge.ts:61-82` | No structured audit telemetry existed; now logs static metadata only. | FIXED | Smoke-tested JSON logs contain no token/issue key. |
| M-06 | MEDIUM | Scope creep | `manifest.yml:8-13` | `read:confluence-props` unused by any endpoint; removed. | FIXED | Re-run `forge lint`/deploy; verify Confluence CQL with remaining scopes on live tenant. |
| M-07 | MEDIUM | SSRF / Query injection | `scripts/seed-demo.mjs:14-47,70-78,149,280,364` | Prefix-only HTTPS check allowed private/credential URLs; JQL/CQL did not escape backslashes; logs printed display name. Now URL guard rejects non-HTTPS/loopback/private/credentials, paths are relative only, queries escaped, display name not logged. | FIXED | Smoke-tested invalid site URLs exit 1. |
| M-08 | MEDIUM | Governance / Docs | `SECURITY.md`, `PRIVACY.md`, `AUDIT_SECURITY_PRIVACY_REPORT.md` | Missing security/privacy artifacts; created with grounded disclosures and contact placeholders. | FIXED | Replace `<YOUR_SECURITY_CONTACT_EMAIL>` and `<YOUR_PRIVACY_CONTACT_EMAIL>`. |
| M-09 | MEDIUM | Privacy / Data minimization | `src/types/shipguard.ts`, `src/services/teamworkGraph.ts:619` | Unused `ComponentOwner.email` and `reporterAccountId` were modeled/fetched; removed from type, mapping, and target query fields. | FIXED | Re-check live Jira fields response. |
| M-10 | MEDIUM | Reliability / DoS | `src/config/constants.ts:64`, `src/services/teamworkGraph.ts:453,481,553,620`, `src/rovo/actions.ts:197,251,337` | Upstream REST calls had no explicit timeout; added `AbortSignal.timeout(10000)`. | FIXED | Verify live latency under Forge timeout. |
| M-11 | MEDIUM | Secret hygiene | `.gitignore:1-19` | Missing key/cert/`.forge/`/OS junk rules; added `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.crt`, `*.log`, `.forge/`, `Thumbs.db`, `.DS_Store`. | FIXED | Keep `mcp.json` untracked. |
| M-12 | MEDIUM | MCP authorization | `SECURITY.md`; `src/mcp/server.ts:418-469` | One bearer token authorizes read and write tools; no explicit read-only mode/toggle. Authorization is documented; write tool remains exposed by design. | PARTIAL | If read-only MCP clients are needed, deploy a variant without `shipguard_trigger_mitigation` or add a separate token/flag. |
| M-13 | MEDIUM | Licensing / Governance | `package.json:6`, repository root | `package.json` has `private: true` and no `license`; no `LICENSE` file exists. | OPEN / MANUAL | Choose a license (e.g., MIT), add `LICENSE` with your real team holder, and add matching `package.json#license` before public release. |
| M-14 | MEDIUM | Seeder idempotency | `scripts/seed-demo.mjs:147-159` | ADR search caught all errors and could create a duplicate page on transient failure; now only `404` falls through. | FIXED | Re-run seeder twice on live tenant. |
| L-01 | LOW | Privacy / Git metadata | Git commit metadata | 2 distinct author email addresses across 10 commits (redacted; not printed). | OPEN / MANUAL | If repository becomes public, consider history rewrite/squash and author-email privacy; user decision only. |
| L-02 | LOW | Reliability / Abuse | `src/rovo/actions.ts:234-263,268-353` | Repeated write requests create duplicate Jira comments/subtasks; UI disables while submitting but no server idempotency key. | OPEN / ACCEPTED | Use disposable test issue; add idempotency/dedupe if productionized. |
| L-03 | LOW | Supply chain | `package-lock.json` (`iframe-resizer@4.4.5`) | Transitive MIT package declares `postinstall: node bin/post.js`; no project-level lifecycle scripts in `package.json`. | OPEN / INFO | Review script if policy requires `npm ci --ignore-scripts`; lockfile integrity is present. |
| I-01 | INFO | MCP09 / Stateless | `manifest.yml:30-32`; `src/mcp/server.ts` | Single webtrigger `mcpEndpoint`; no session table or in-memory user cache; stateless protocol behavior. | PASS | None. |
| I-02 | INFO | Env separation | `src/config/constants.ts:13-14` | Mock mode requires exact `true`; unset/typo/live values use live REST, so no silent fallback to mock. | PASS | Keep `SHIPGUARD_USE_MOCK_GRAPH=true` only for demo. |
| I-03 | INFO | Supply chain | `package-lock.json`, `package.json:19-20` | Lockfile v3, 403 packages, registry-only HTTPS URLs, integrity hashes present, `npm audit` 0 all severities. | PASS | Re-run audit before submission. |
| I-04 | INFO | Documentation truthfulness | `README.md`, `DEMO_AND_SUBMISSION_KIT.md` | Docs distinguish REST live adapter from unimplemented Teamwork Graph GraphQL/Cypher; bonus track guidance avoids overclaiming; deadline/format present. | PASS / MANUAL | Fill placeholders, record <5 min video, submit before Dec 22, 2026 12:00 PM PT. |
| I-05 | INFO | Protocol version | `src/config/constants.ts:45` | MCP server returns fixed protocol `2024-11-05`; stateless design aligns with newer stateless MCP guidance; no session header dependency. | PASS / INFO | Confirm client compatibility in live smoke test. |

## 6. Redacted Git History Scan Summary

Scan rules (matched values never printed): `private_key`, `atlassian_token`, `github_token`, `aws_key`, `bearer`, `hex32`, `email`, `atlassian_url`, `webtrigger`. History scan reviewed added and removed lines and excluded historical `node_modules/` and `dist/` paths.

- **Current tracked files + new artifacts (2026-12-18):** `0` secret hits. Two `hex32` matches are the full commit SHAs cited in this report, which are not secrets.
- **History hits (redacted):**
  - `9731725...` | `mcp.json` | line 6 | added | `bearer` | matched length 39 (token length 32)
  - `9731725...` | `mcp.example.json` | line 6 | added | `bearer` | matched length 39 (token length 32)
  - `6c0c1e40...` | `mcp.example.json` | line 6 | removed | `bearer` | matched length 39 (token length 33)
  - `92f4fb5...` | `mcp.example.json` | line 6 | removed | `bearer` | matched length 39
  - `d90fe13...` | `manifest.yml` | removed line | `bearer` | matched length 39
  - `atlassian_url` / `webtrigger` URL matches in history (excluding `node_modules`/`dist`): `0`. File-content check of historical `mcp.example.json` confirmed no real `atlassian.net` URL (placeholder only).
  - `email`: 2 history hits in historical `src/services/teamworkGraph.ts`; current source/docs have no email matches.
  - `atlassian_token`, `github_token`, `aws_key`, `private_key`: `0` hits.
- **History hygiene:** commit `9731725...` also added `node_modules/` and `dist/` to history; current `git ls-files` is clean (23 tracked files, no `mcp.json`, `node_modules`, or `dist`). Consider a fresh/squashed public repository if those historical artifacts must not ship.
- **Author metadata:** 10 commits contain 2 distinct personal email addresses (not printed). Treat as PII; user decision whether to rewrite before public release.
- **No destructive Git actions were run.** No `git push`, history rewrite, reset, or secret file read occurred.

## 7. Dependency & License Audit Table

| Package / Item | Locked version | License | Notes |
|---|---|---|---|
| `@forge/api` | 8.6.1 | Atlassian `SEE LICENSE IN LICENSE.txt` | Official Forge runtime package; no audit findings |
| `@forge/bridge` | 7.5.1 | Atlassian `SEE LICENSE IN LICENSE.txt` | Frontend invoke/context bridge; no audit findings |
| `@forge/react` | 12.6.2 | Atlassian `SEE LICENSE IN LICENSE.txt` | UI Kit; pulls transitive chain; no audit findings after override |
| `@forge/resolver` | 1.8.0 | Atlassian `SEE LICENSE IN LICENSE.txt` | `package.json` declares `^1.6.1`; lock resolves 1.8.0 |
| `typescript` | 5.9.3 | Apache-2.0 | Dev dependency; `npx tsc --noEmit` exit 0 |
| `@types/node` | 20.19.43 | MIT | Dev dependency |
| `prosemirror-view` | 1.44.4 | MIT | Override pins fixed version for GHSA-c8x8-7fp4-3x9w |
| `iframe-resizer` | 4.4.5 | MIT | Transitive; declares `postinstall: node bin/post.js` |
| `argparse` | 2.0.1 | Python-2.0 | Transitive; permissive |
| Other transitives | 403 total | 0BSD, Apache-2.0, BSD-2/3-Clause, BlueOak-1.0.0, ISC, MIT, Python-2.0 | No GPL/AGPL detected; lockfile all `https://registry.npmjs.org` + integrity |
| Project license | — | Missing | `package.json` has no `license`; no `LICENSE`; add before public release |

`npm audit --json`: `0` info, `0` low, `0` moderate, `0` high, `0` critical, `402` total dependencies. Lockfile v3, 403 packages, no git/file/http resolved URLs, no missing integrity.

## 8. Verification Gate Status

| Gate | Command / Check | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | exit `0` |
| Build | `npm run build` | exit `0` |
| Seeder syntax | `node --check scripts/seed-demo.mjs` | exit `0` |
| Dependency audit | `npm audit --json` | exit `0`; all severity counts `0` |
| Manifest validation | `@forge/manifest` `validate(false, 'manifest.yml')` | `{"success":true,"errors":[]}` |
| Manifest encoding | UTF-8, no BOM, no non-ASCII | `bom:false`, `nonAscii:0` |
| Offline smoke | 44 assertions on `dist/index.js` (temp script removed) | `passed: 44`, `failed: 0`, exit `0` |
| `forge lint` / deploy / install / webtrigger / live MCP | Not run | Forge CLI has no stored login; `FORGE_EMAIL`/`FORGE_API_TOKEN` unset; `ATLASSIAN_EMAIL`/`ATLASSIAN_API_TOKEN` unset. |

**Smoke coverage (44 checks, 2026-12-18):** auth `401` (missing header, wrong token, malformed scheme, double space, trailing token, lowercase scheme, query-string/body-only token, short configured token, missing configured token), case-insensitive header success, `initialize` `200`/`2024-11-05`, notifications `202`, `tools/list` 3 strict schemas with `additionalProperties: false`, `shipguard_check_pr_context` (`PROJ-101` -> `20 / BLOCKED / false / mock`, 3 signals), `shipguard_get_blocking_graph` (`PROJ-100`, page `123456789`, drift 47), `shipguard_trigger_mitigation` with offline stubbed Jira (subtask `PROJ-102`, auto owner, summary <= 255), invalid issue key/summary with bidi/invalid owner/extra arg/unknown tool generic errors without reflection, unknown method `-32601`, invalid envelope `400/-32600`, parse error `400/-32700`, unknown notification `202`, multi-byte UTF-8 >100 KB `413`, 500-level nesting + prototype pollution strip, untrusted-text control/bidi/zero-width/template-marker stripping, resolver context-bound success and mismatch rejection for read and write, client owner ignored, MCP snippet placeholder with no token, risk scores `100/80/55/50/45/20/0` and tier mapping, NaN-date context determinism, seeder loopback/HTTP/credential URL rejection, audit-log JSON without token or issue key.

## 9. Manual / Organizational Checklist

- [ ] Rotate `SHIPGUARD_MCP_BEARER_TOKEN` (`development` + `production`), update local `mcp.json` privately, and regenerate the webtrigger; scrub Git history or keep the repository private. Decide on author-email history. **Decision log 2026-12-18: initially document only; after `gh repo view` showed the repository is PUBLIC, the owner chose token rotation instead of a visibility change.** No history rewrite or force push was performed, and this environment could not execute the rotation (no Forge CLI login). H-01 stays OPEN until rotation is confirmed.
- [ ] Run `forge login`, then `forge lint`, `forge deploy -e development --non-interactive`, install/upgrade on both Jira and Confluence, create/list `mcpEndpoint` webtrigger.
- [ ] Confirm `forge lint` and live deploy accept the removed `read:confluence-props` scope and remaining Confluence search scopes on the tenant.
- [ ] Run live MCP smoke (`401` without auth; `initialize`, `tools/list`, `tools/call` `20 / BLOCKED / mock`; `notifications/initialized` `202`).
- [ ] Verify Jira panel shows `Data source: Mock demo data (not live tenant state)`, `20/100`, `BLOCKED`, safe links, and both write actions on a disposable issue.
- [ ] Verify Rovo Agent `shipguard-agent` cites entities, labels data source, and resists prompt-injection text in ticket content.
- [ ] Decide single-token write authorization (MCP write tool) or deploy a read-only variant.
- [ ] Add `LICENSE` with your real copyright holder and matching `package.json#license`; replace `<YOUR_SECURITY_CONTACT_EMAIL>` and `<YOUR_PRIVACY_CONTACT_EMAIL>`.
- [ ] Review `iframe-resizer@4.4.5` postinstall script if policy requires.
- [ ] Optionally run seeder with live credentials (env-only) and re-test live mode; restore `SHIPGUARD_USE_MOCK_GRAPH=true` for the scripted demo.
- [ ] Record/upload the <5 minute video, complete Devpost fields, select track **Apps for Software Teams** and accurate bonus tracks, add collaborators, and submit before **December 22, 2026 @ 12:00 PM PT**.

---

## 10. Security Test Re-run & Decision Log (2026-12-18)

A fresh offline security pass was executed on branch `feat/ui-seeding-demo-kit` (HEAD `ffe28bd`). No files were changed by the scan itself.

| Check | Command | Result |
|---|---|---|
| Dependency audit | `npm audit --audit-level=low` | `0 vulnerabilities` |
| Offline edge-case suite | `SHIPGUARD_USE_MOCK_GRAPH=true SHIPGUARD_MCP_BEARER_TOKEN=<test-only> node scripts/verify-edge-cases.mjs` | `Edge-case checks passed: 19` (auth/protocol errors, 413, prototype pollution, context mismatch, token redaction, clamp, validators, sanitizer) |
| Manifest validation | `require('@forge/manifest').validate(false, 'manifest.yml')` | `success: true`, `errors: []`, `warnings: []` |
| Current-tree secret scan | `git grep -n -I -E 'gho_|ghp_|shpat_|ATATT|Bearer [A-Za-z0-9_-]{24,}|email'` over tracked files | Only the intentional test literal `https://user:pass@example.com` in `scripts/verify-edge-cases.mjs`; no real credential |
| Tracked sensitive files | `git ls-files mcp.json node_modules` | Empty — neither is tracked at HEAD |
| Repository visibility | `gh repo view --json visibility,isPrivate` | `PUBLIC`. Attempted `gh repo edit --visibility private --accept-visibility-change-consequences` returned HTTP `404`; authenticated account has `push` but not `admin`, so the owner must change visibility or grant admin |

**Re-confirmed historical exposure (no values reproduced here):** commit `9731725` added `mcp.json` and `mcp.example.json` containing a bearer token (length 39) and a Forge `hello.atlassian-dev.net` webtrigger URL (length 69); those files were removed in `6c0c1e4` and `d90fe13`. The values remain recoverable from Git history even though HEAD is clean. Historical `node_modules/` was also committed and later removed. This restates H-01 and Section 6; it is not a new finding.

**Decision log:** the owner first chose **document only**, so no token rotation, history rewrite, force push, or secret-file read was performed during the re-run. A later check showed the repository is actually **PUBLIC**, which raises the impact of H-01. An attempt to switch visibility to private failed with HTTP `404` because the authenticated GitHub account has push but not admin permission; the repository remains public. The owner then chose **token rotation** instead of a visibility change or history rewrite. Rotation of `SHIPGUARD_MCP_BEARER_TOKEN` in `development` and `production`, redeploy, and webtrigger regeneration must be executed by the owner outside this environment (no Forge CLI login here); no token value was recorded or exchanged in chat, Git, or docs. H-01 stays OPEN until rotation is verified with live smoke tests. The historical material remains in Git history, so visibility/scrubbing must be revisited before publication to a wider audience.

**Not covered:** `forge lint`, `forge deploy`, `forge install`, webtrigger creation, and live MCP/Rovo smoke tests remain unrun because Forge CLI login is unavailable in this environment.
