# ShipGuard Security, Privacy & Codegeist 2026 Readiness Audit

**Date:** 2026-12-21  
**Repository:** `D:\Project\ShipGuard-Pre-Release-PR-Context-Gate` (branch `main`, HEAD `a9723f2`)  
**Scope:** all tracked source, config, scripts, and documentation; non-secret files only. `mcp.json` and `.env*` were not read, printed, modified, or committed.  
**Method:** manual code review across 10 domains, OWASP MCP Top 10 review, redacted current-tree and Git-history pattern scan, dependency/license inspection, offline manifest validation, offline mock-workspace verification, and offline edge-case suite against `dist/`.

## 1. Executive Summary & Verdict

**Verdict: READY AFTER MANUAL ACTIONS**

All automated/offline gates pass. The code is hardened for the demo, but publication and live verification still need manual work:

1. Rotate `SHIPGUARD_MCP_BEARER_TOKEN` and scrub/squash Git history or keep the repository private, because the repository is public and earlier commits contain bearer token material.
2. Forge CLI is logged in; `forge lint` exits `0`, v4.1.0 is deployed to `development` with `MAJOR_VERSION_RULE` approved, Jira + Confluence installs are `Up-to-date` at major version 4, `mcpEndpoint` exists, `SHIPGUARD_MCP_ENDPOINT_URL` is set, and unauthenticated MCP returns `401`. Remaining: align local `mcp.json` with the encrypted Forge variable and run the authenticated live MCP smoke plus live Rovo/owner-comment checks.
3. Align local `mcp.json` with the encrypted Forge variable through a private channel (local token is 32 chars, Forge variable is 64 chars; no value read/printed) and complete the live authenticated MCP smoke.
4. Complete the manual Rovo/browser checks, record and upload the video, complete Devpost fields with only truthful bonus tracks (**Best Agents** and **Best app with Atlassian MCP**), add collaborators, and submit before the deadline.

`LICENSE` (MIT), `package.json#license`, and the security/privacy contacts (`Fluxxanoire@proton.me` in `SECURITY.md` and `PRIVACY.md`) are now in place.

**Finding counts:** CRITICAL `0` | HIGH `6` (5 fixed, 1 open/manual) | MEDIUM `14` (13 fixed, 1 partial) | LOW `3` (1 partial, 1 open/manual, 1 open/info) | INFO `5` pass (total `28`).

## 2. Data Flow & Attack Surface Map

```text
Jira Issue Panel (Forge UI Kit)
  -> @forge/bridge invoke -> uiResolver (context-bound)
  -> getTeamworkGraphContext -> scoreRisk
  -> GateAnalysisResult:
       score/tier, gateChecks (PASS|FAIL|UNAVAILABLE), warnings[],
       deterministic sanitized prSummaryMarkdown, source: mock|live
  -> write resolvers -> Rovo action validation -> @forge/api asApp requestJira
  -> no external fetch; Confluence via requestConfluence

Rovo Agent (shipguard-agent)
  -> manifest action handlers (analyzeReleaseReadiness, postGateReportToJira, createMitigationSubtask)
  -> input validation -> context provider / scoreRisk -> typed ADF output
  -> @forge/api asApp requestJira writes
  -> createMitigationSubtask reads parent subtasks first (duplicate guard, alreadyExists)
  -> no LLM credit use; workspace text treated as untrusted data

MCP Webtrigger (single endpoint: mcpEndpoint)
  -> Authorization bearer check (SHA-256 + timingSafeEqual)
  -> 100 KB UTF-8 byte limit -> JSON-RPC 2.0 parse -> prototype/depth sanitize
  -> tools/list (strict schemas + annotations) or tools/call (allowlisted args)
  -> read tools: context provider + scoreRisk (gateChecks, warnings, prSummaryMarkdown)
  -> write tool: createMitigationSubtask delegate (duplicate guard, alreadyExists)
  -> @forge/api asApp requestJira; no session state, no external fetch

Live context provider (SHIPGUARD_USE_MOCK_GRAPH != true)
  -> Jira issue/links/components/incidents (JQL) -> sanitize
  -> Confluence CQL ADR search -> sanitize; failure => adrFreshness UNAVAILABLE + warning
  -> owner sign-off: owner-authored target-issue comments (<=100, newest first)
       author accountId + ADF/string text matched for /\bshipguard\s+sign[-\s]?off\b/i
       processed in memory only; failure => ownerSignOff UNAVAILABLE + warning
  -> any UNAVAILABLE check downgrades SAFE_TO_SHIP to REVIEW_REQUIRED
```

**Trust boundaries and untrusted inputs:** MCP headers/body and tool arguments; UI resolver payload/context; Rovo action inputs; Jira/Confluence text fields (summary, status, component, incident, page title, owner display name, links); live owner comment authors/bodies (used solely to derive sign-off status); environment variables; upstream REST response shapes.

**Authorization model:** Forge executes with app scopes via `asApp()`. The UI resolver is bound to the Forge issue context when present and rejects mismatched payload keys; `executeMitigation` derives the owner server-side. Rovo and MCP use app permissions; a single MCP bearer token authorizes all three tools, including the write tool. See `SECURITY.md`.

## 3. Personal Data Inventory (GDPR / CCPA-CPRA)

| Data element | Source | Purpose | Exposed to | Stored | Notes |
|---|---|---|---|---|---|
| Jira issue key, ID, summary, status, status category, components, created/updated, URL, issue links, labels | Jira REST | Release gate context and citations | UI, Rovo, MCP | No | Workspace content; sanitized before output |
| Assignee account ID (blockers/target) | Jira REST | Blocker owner citation / mitigation owner | UI, Rovo, MCP | No | Validated against account-ID format |
| Component owner account ID and display name | Jira project components | Owner sign-off citation and assignment | UI, ADF, Rovo, MCP | No | No email requested or modeled |
| Owner-authored Jira comments on the target issue: comment ID, author account ID, body text (ADF/plain) | Jira REST comments endpoint | Match `ShipGuard sign-off` marker from a component owner to derive sign-off status | Derived boolean/sign-off status only (account ID already in owner model) | No | Fetched only when target has component owners; max 100 recent comments; matched in memory; comment text never logged, stored, or returned; lookup failure marks `ownerSignOff` `UNAVAILABLE`; disclosed in `PRIVACY.md` |
| Confluence page ID, title, space key, content type, timestamps, URLs, ADR flag, linked issue keys | Confluence REST/CQL | Stale ADR detection and citations | UI, Rovo, MCP | No | Title/space sanitized |
| Incident key, summary, status, severity, component, created, URL | Jira JQL search | Recent P1/P2 component incident signal | UI, Rovo, MCP | No | Labels mapped; text sanitized |
| Reporter account ID, email address | Not requested | — | — | No | Removed from target query/model (`teamworkGraph.ts`); `ComponentOwner.email` removed |
| MCP bearer token, Authorization header | Client request | Authentication only | App memory | No | Never logged, returned, or persisted |
| Client IP / User-Agent / request metadata | Forge/webtrigger platform | Platform handling only | Atlassian platform | No app storage | App does not log these |
| Audit metadata (surface, static action/tool, outcome, status/code, error category) | App | Security/operability logging | Atlassian Forge logs | Per Forge log retention | No tokens, headers, keys, account IDs, emails, comment text, or ticket text |

**Privacy posture:** ShipGuard is stateless. It uses no Forge Storage, database, KVS, or external service; it declares no `external.fetch` permission; it does not call an LLM or sell/share data. Owner comments are read transiently from Jira to verify sign-off and are never persisted or returned. Because no personal data is stored, Atlassian's Personal Data Reporting API cycle is currently N/A. Trigger condition if storage is ever added: track retrieval timestamp, store one copy per account, exclude `unknown` account IDs, support erasure on uninstall, and report stored data as required. Details are in `PRIVACY.md`.

## 4. OWASP MCP Top 10 Scorecard

| ID | Category | Status | Evidence / Notes |
|---|---|---|---|
| MCP01 | Token Mismanagement & Secret Exposure | PARTIAL | Current tree has 0 secret-pattern hits beyond intentional public contact/test literals; token is an encrypted Forge variable; `getMcpConfigSnippet` returns a placeholder; no token logs. **Open:** historical Git commit contains token material in `mcp.json`/`mcp.example.json`; rotate and scrub history or keep repo private. Local `mcp.json` is untracked and was not read. |
| MCP02 | Privilege Escalation via Scope Creep | PASS | `manifest.yml:8-13` has 6 scopes; unused `read:confluence-props` removed; no external fetch. Single bearer token authorizes read+write tools; documented in `SECURITY.md`; read-only toggle is optional future hardening. |
| MCP03 | Tool Poisoning & Schema Integrity | PASS | `src/mcp/server.ts` declares strict schemas (`additionalProperties:false`, pattern/min/max), `TOOL_ALLOWED_ARGS` runtime allowlist, static tool metadata, and explicit annotations: read tools `readOnlyHint: true`, trigger tool `readOnlyHint: false`, all tools `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`. No workspace-controlled metadata. |
| MCP04 | Software Supply Chain & Dependency Tampering | PARTIAL | `npm audit --audit-level=low` reports 0 vulnerabilities at all severities; lockfile v3 registry-only with integrity hashes; `prosemirror-view` override pinned at `1.44.4`; `@forge/api` locked `8.6.1`. **Open:** `iframe-resizer@4.4.5` declares a transitive `postinstall` script (`node bin/post.js`); review if `--ignore-scripts` is required. |
| MCP05 | Command Injection & Arbitrary Execution | PASS | No `child_process`, `spawn`, `exec`, `eval`, `new Function`, or dynamic `require`/`import` in `src/`. Only regex `.exec` calls. Seeder uses HTTPS `fetch` only with fixed paths. |
| MCP06 | Prompt Injection via Contextual Payloads | PASS | `sanitizeUntrustedText` strips C0/C1 controls, bidi overrides, zero-width chars, and line separators; status/components/owner names/comment text extraction are sanitized; MCP returns structured data; `manifest.yml` prompt rule treats workspace text as untrusted. **Manual:** validate in live Rovo Chat. |
| MCP07 | Insufficient AuthN/AuthZ & Stateless Protocol Hygiene | PASS | Fail-closed strict `Bearer` parsing, SHA-256 + `timingSafeEqual`, min 16 visible ASCII chars, case-insensitive header lookup, query/body tokens ignored; strict JSON-RPC envelopes, notifications `202`, `-32601` / `-32602` / `-32700`, 413; no session table or `Mcp-Session-Id`. |
| MCP08 | Lack of Audit & Telemetry | PASS | `src/utils/auditLog.ts` emits structured non-PII metadata for MCP calls, Rovo actions, and UI resolvers; tokens/issue keys/args/comment text excluded. |
| MCP09 | Shadow MCP Servers | PASS | Exactly one `webtrigger` (`mcpEndpoint`) in `manifest.yml`; no stray HTTP handlers, debug routes, or additional endpoints. |
| MCP10 | Context Injection & Over-Sharing | PASS | No module-level mutable caches/session data; `source` is returned and labeled in UI/ADF/MCP; `gateChecks` and `warnings` expose incomplete context instead of implying safety; stateless per-request processing; data minimization applied. |

## 5. Full Findings Table

| ID | Severity | Domain | File:Line | Evidence | Status | Fix / Recommendation |
|---|---|---|---|---|---|---|
| H-01 | HIGH | Secrets / Git history | `mcp.json` (untracked), `mcp.example.json`, `manifest.yml`; history commits `9731725...`, `6c0c1e40...`, `92f4fb5...`, `d90fe13...` | Redacted history scan (added and removed lines, excluding `node_modules`/`dist`): bearer token material in historical `mcp.json` and `mcp.example.json` (commit `9731725...`, matched length 39; token length 32), `mcp.example.json` (commit `6c0c1e40...`, token length 33; later removed in `92f4fb5...`), and `manifest.yml` (commit `d90fe13...`). No real `atlassian.net` URL matched in history. Current tracked-tree scan: 0 secret hits (intentional test literal `https://user:pass@example.com` in `scripts/verify-edge-cases.mjs`, public contact email in `SECURITY.md`/`PRIVACY.md`, and full commit-SHA `hex32` matches in this report are not secrets). | OPEN / MANUAL | Rotate `SHIPGUARD_MCP_BEARER_TOKEN`, update local `mcp.json` privately, and scrub/squash Git history before making the repo public (or keep private). Do not print the token. |
| H-02 | HIGH | AuthZ / Confused deputy | `src/resolvers/uiBridge.ts:39-58,108-155` | Resolver previously preferred payload issue key and trusted client-supplied owner; now context key is authoritative, mismatches rejected, and owner is derived server-side. | FIXED | Keep context binding; test in live Jira panel. |
| H-03 | HIGH | AI/MCP safety / Integrity | `src/types/shipguard.ts`, `src/services/riskScorer.ts`, `src/frontend/index.tsx`, `src/rovo/actions.ts`, `src/mcp/server.ts` | UI/Rovo/ADF/MCP previously did not label mock vs live; `source` is now included and displayed/posted, together with `warnings[]`, four-check matrix, and source-labeled PR summary. Mock source cannot silently pass as live state. | FIXED | Confirm source label in live panel, ADF comment, and MCP output. |
| H-04 | HIGH | Prompt injection / Sanitization | `src/utils/inputValidation.ts` | Bidi overrides and zero-width chars were not stripped; now sanitized and rejected in summaries; template markers neutralized; extracted sign-off comment text is sanitized before matching. | FIXED | Validate live Rovo prompt-injection behavior manually. |
| H-05 | HIGH | DoS / Prototype pollution | `src/utils/inputValidation.ts` | Recursive JSON sanitizer had no depth cap; now caps at 32 and returns `null` beyond depth. | FIXED | Edge-case suite verifies 500-level nesting/prototype strip. |
| H-06 | HIGH | Logic / Reliability | `src/services/teamworkGraph.ts` | Owner lookup fell back to all project components when target had no components, masking missing ownership; now returns `[]`, and owner/sign-off lookup failure marks `ownerSignOff` `UNAVAILABLE`. | FIXED | Verify `PROJ-102` (no sign-off) vs `PROJ-101`/`PROJ-103` (signed off) in mock; verify live comment lookup. |
| M-01 | MEDIUM | MCP auth | `src/mcp/server.ts` | Length check comparison could expose token length; malformed Bearer variants now rejected and fixed-length SHA-256 compare used. | FIXED | Edge-case suite covers missing/malformed/wrong auth. |
| M-02 | MEDIUM | MCP schema integrity | `src/mcp/server.ts` | Input schemas lacked patterns/min/max and runtime accepted extra keys; now strict schemas, allowlist, and tool annotations. | FIXED | Edge-case suite verifies annotated schemas and extra-arg rejection. |
| M-03 | MEDIUM | Info disclosure | `src/mcp/server.ts` | Unknown tool/method errors echoed user strings; now generic messages. | FIXED | Edge-case suite verifies no reflection. |
| M-04 | MEDIUM | URL / open redirect | `src/utils/inputValidation.ts`, `src/services/teamworkGraph.ts`, `src/frontend/index.tsx` | Base URLs, Confluence `_links`, and UI `Link href` were not HTTPS-validated; now validated/rejected and non-HTTPS links render as text. | FIXED | Edge-case suite covers URL helper cases + UI compile. |
| M-05 | MEDIUM | MCP08 audit | `src/utils/auditLog.ts`, `src/mcp/server.ts`, `src/rovo/actions.ts`, `src/resolvers/uiBridge.ts` | No structured audit telemetry existed; now logs static metadata only (no tokens, keys, account IDs, comment text, or ticket text). | FIXED | Edge-case suite verifies audit JSON contains no token/issue key. |
| M-06 | MEDIUM | Scope creep | `manifest.yml:8-13` | `read:confluence-props` unused by any endpoint; removed. | FIXED | Deployed v4.1.0 with `MAJOR_VERSION_RULE` approved; verify Confluence CQL on live tenant. |
| M-07 | MEDIUM | SSRF / Query injection | `scripts/seed-demo.mjs` | Prefix-only HTTPS check allowed private/credential URLs; JQL/CQL did not escape backslashes; logs printed display name. Now URL guard rejects non-HTTPS/loopback/private/credentials, paths are relative only, queries escaped, display name not logged. | FIXED | Edge-case suite covers invalid site URL rejection. |
| M-08 | MEDIUM | Governance / Docs | `SECURITY.md`, `PRIVACY.md`, `AUDIT_SECURITY_PRIVACY_REPORT.md` | Security/privacy artifacts created with grounded disclosures; contacts replaced with `Fluxxanoire@proton.me`; `PRIVACY.md` now discloses owner-comment sign-off reading, in-memory processing, and fail-safe behavior; docs updated for 21-entity fixtures and 23-check suite. | FIXED | Keep docs in sync when behavior changes. |
| M-09 | MEDIUM | Privacy / Data minimization | `src/types/shipguard.ts`, `src/services/teamworkGraph.ts` | Unused `ComponentOwner.email` and `reporterAccountId` were modeled/fetched; removed from type, mapping, and target query fields. | FIXED | Re-check live Jira fields response. |
| M-10 | MEDIUM | Reliability / DoS | `src/config/constants.ts`, `src/services/teamworkGraph.ts`, `src/rovo/actions.ts` | Upstream REST calls had no explicit timeout; added `AbortSignal.timeout(10000)`. | FIXED | Verify live latency under Forge timeout. |
| M-11 | MEDIUM | Secret hygiene | `.gitignore` | Missing key/cert/`.forge/`/OS junk rules; added `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.crt`, `*.log`, `.forge/`, `Thumbs.db`, `.DS_Store`. | FIXED | Keep `mcp.json` untracked. |
| M-12 | MEDIUM | MCP authorization | `SECURITY.md`; `src/mcp/server.ts` | One bearer token authorizes read and write tools; no explicit read-only mode/toggle. Authorization is documented; write tool remains exposed by design. | PARTIAL | If read-only MCP clients are needed, deploy a variant without `shipguard_trigger_mitigation` or add a separate token/flag. |
| M-13 | MEDIUM | Licensing / Governance | `package.json`, `LICENSE` | `package.json` has `"license": "MIT"`; root `LICENSE` (MIT, "The ShipGuard Team") exists. | FIXED | None. |
| M-14 | MEDIUM | Seeder idempotency | `scripts/seed-demo.mjs` | ADR/issue/component lookups now fall through only on HTTP `404` (other failures abort instead of creating duplicates); seeder also covers three components, six issues, and idempotent owner sign-off comments on `PROJ-101`/`PROJ-103`. | FIXED | Re-run seeder twice on live tenant when credentials are available. |
| L-01 | LOW | Privacy / Git metadata | Git commit metadata | 2 distinct author email addresses across 10 commits (redacted; not printed). | OPEN / MANUAL | If repository becomes public, consider history rewrite/squash and author-email privacy; user decision only. |
| L-02 | LOW | Reliability / Abuse | `src/rovo/actions.ts` | Repeated mitigation subtask requests previously created duplicates; `createMitigationSubtask` now fetches parent `subtasks`, compares normalized summaries, and returns the existing subtask with `alreadyExists: true` and no Jira write. `postGateReportToJira` still posts a new comment on each call (repeatable audit action; UI disables while submitting). | PARTIAL | Verify duplicate reuse in browser/live smoke; add comment dedupe only if repeated report posts become a problem. |
| L-03 | LOW | Supply chain | `package-lock.json` (`iframe-resizer@4.4.5`) | Transitive MIT package declares `postinstall: node bin/post.js`; no project-level lifecycle scripts in `package.json`. | OPEN / INFO | Review script if policy requires `npm ci --ignore-scripts`; lockfile integrity is present. |
| I-01 | INFO | MCP09 / Stateless | `manifest.yml:29-31`; `src/mcp/server.ts` | Single webtrigger `mcpEndpoint`; no session table or in-memory user cache; stateless protocol behavior. | PASS | None. |
| I-02 | INFO | Env separation | `src/config/constants.ts` | Mock mode requires exact `true`; unset/typo/live values use live REST, so no silent fallback to mock. | PASS | Keep `SHIPGUARD_USE_MOCK_GRAPH=true` only for demo. |
| I-03 | INFO | Supply chain | `package-lock.json`, `package.json` | Lockfile v3, 402 packages, registry-only HTTPS URLs, integrity hashes present, `npm audit` 0 all severities, `@forge/api` locked `8.6.1`. | PASS | Re-run audit before submission. |
| I-04 | INFO | Documentation truthfulness | `README.md`, `DEMO_AND_SUBMISSION_KIT.md`, `FINAL_SUBMISSION_CHECKLIST.md`, `docs/*`, `AUDIT_SECURITY_PRIVACY_REPORT.md`, `SECURITY.md`, `PRIVACY.md` | Docs distinguish REST live adapter from unimplemented Teamwork Graph GraphQL/Cypher; bonus track guidance lists only Best Agents and Best app with Atlassian MCP; deadline/format/fixture counts (21 entities, 23 edge checks) documented. | PASS / MANUAL | Fill placeholders, record <5 min video, submit before Dec 22, 2026 12:00 PM PT. |
| I-05 | INFO | Protocol version | `src/config/constants.ts` | MCP server returns fixed protocol `2024-11-05`; stateless design aligns with newer stateless MCP guidance; no session header dependency. | PASS / INFO | Confirm client compatibility in live smoke test. |

## 6. Redacted Git History Scan Summary

Scan rules (matched values never printed): `private_key`, `atlassian_token`, `github_token`, `aws_key`, `bearer`, `hex32`, `email`, `atlassian_url`, `webtrigger`. History scan reviewed added and removed lines and excluded historical `node_modules/` and `dist/` paths.

- **Current tracked files + new artifacts (2026-12-21):** `0` secret hits. Expected non-secret matches are the full commit SHAs cited in this report (`hex32`, not secrets), the intentional test literal `https://user:pass@example.com` in `scripts/verify-edge-cases.mjs`, the documented public contact email in `SECURITY.md`/`PRIVACY.md`, and the test-only bearer value in the offline suite commands.
- **History hits (redacted):**
  - `9731725...` | `mcp.json` | line 6 | added | `bearer` | matched length 39 (token length 32)
  - `9731725...` | `mcp.example.json` | line 6 | added | `bearer` | matched length 39 (token length 32)
  - `6c0c1e40...` | `mcp.example.json` | line 6 | removed | `bearer` | matched length 39 (token length 33)
  - `92f4fb5...` | `mcp.example.json` | line 6 | removed | `bearer` | matched length 39
  - `d90fe13...` | `manifest.yml` | removed line | `bearer` | matched length 39
  - `atlassian_url` / `webtrigger` URL matches in history (excluding `node_modules`/`dist`): `0`. File-content check of historical `mcp.example.json` confirmed no real `atlassian.net` URL (placeholder only).
  - `email`: 2 history hits in historical `src/services/teamworkGraph.ts`; current source has no email matches (the only current email is the intentional public contact in `SECURITY.md`/`PRIVACY.md`).
  - `atlassian_token`, `github_token`, `aws_key`, `private_key`: `0` hits.
- **History hygiene:** commit `9731725...` also added `node_modules/` and `dist/` to history; current `git ls-files` is clean (no `mcp.json`, `node_modules`, or `dist`). Consider a fresh/squashed public repository if those historical artifacts must not ship.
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
| Other transitives | 402 total | 0BSD, Apache-2.0, BSD-2/3-Clause, BlueOak-1.0.0, ISC, MIT, Python-2.0 | No GPL/AGPL detected; lockfile all `https://registry.npmjs.org` + integrity |
| Project license | MIT | `LICENSE` + `package.json#license` | Copyright (c) 2026 The ShipGuard Team |

`npm audit --audit-level=low`: `found 0 vulnerabilities` (`0` info, `0` low, `0` moderate, `0` high, `0` critical, `402` total dependencies). Lockfile v3, 402 packages, no git/file/http resolved URLs, no missing integrity.

## 8. Verification Gate Status

| Gate | Command / Check | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | exit `0` |
| Build | `npm run build` | exit `0` |
| Seeder syntax | `node --check scripts/seed-demo.mjs` | exit `0` |
| Verification script syntax | `node --check scripts/verify-mock-workspace.mjs`, `node --check scripts/verify-edge-cases.mjs` | exit `0` |
| Dependency audit | `npm audit --audit-level=low` | exit `0`; `found 0 vulnerabilities` |
| Manifest validation | `@forge/manifest` `validate(false, 'manifest.yml')` | `{"success":true,"errors":[]}` |
| Manifest encoding | UTF-8, no BOM, no non-ASCII | `bom:false`, `nonAscii:0` |
| Offline mock workspace | `SHIPGUARD_USE_MOCK_GRAPH=true node scripts/verify-mock-workspace.mjs` | exit `0`; `Mock workspace OK: 21 entities; PROJ-101 20/BLOCKED; PROJ-102 55/REVIEW_REQUIRED; PROJ-103 100/SAFE_TO_SHIP` |
| Offline edge-case suite | `SHIPGUARD_USE_MOCK_GRAPH=true SHIPGUARD_MCP_BEARER_TOKEN=<test-only-token> node scripts/verify-edge-cases.mjs` | exit `0`; `Edge-case checks passed: 23` |
| Tracked-tree secret/dependency hygiene | `git ls-files mcp.json node_modules dist .env .forge` + redacted `git grep` scan | No sensitive files tracked; no real secret hits |
| `forge lint` | `forge lint` (2026-12-21) | exit `0`; `No issues found.` |
| `forge deploy` / `forge install` / `forge webtrigger` | 2026-12-21 | App v4.1.0 deployed to `development` (major version 4, `Success`; `MAJOR_VERSION_RULE` approved); `forge install list` shows Jira + Confluence `majorVersion 4 (Latest)`, `appVersion 4`, `Up-to-date`; `mcpEndpoint` exists; `SHIPGUARD_MCP_ENDPOINT_URL` set; unauthenticated MCP returns HTTP `401`. |
| Live authenticated MCP smoke | Manual | Pending: local `mcp.json` token (32 chars) differs from encrypted Forge variable (64 chars); `mcp.json` is never read by scripts. |

**Edge-case coverage (23 checks, 2026-12-21):** MCP rejects missing auth header, malformed bearer header, parse error `-32700`, invalid JSON-RPC envelope `-32600`, oversized UTF-8 body `413`; notification returns `202`; `tools/list` returns strict schemas + annotations; `shipguard_check_pr_context` returns enriched output (`gateChecks`, `warnings`, `prSummaryMarkdown`, `source`); `shipguard_get_blocking_graph` returns blocker + stale ADR evidence; `shipguard_trigger_mitigation` rejects/forwards correctly; invalid args; prototype pollution stripped; resolver context mismatch rejected and client owner ignored; MCP snippet never includes token; 21-entity all-tier fixtures (`PROJ-101`, `PROJ-102`, `PROJ-103`); `UNAVAILABLE` fail-safe downgrade (`SAFE_TO_SHIP` -> `REVIEW_REQUIRED`); PR-summary determinism/sanitization; score clamping; duplicate mitigation guard returns existing subtask with `alreadyExists: true` and performs no second Jira write; validators; text/object sanitization. The mock workspace verifier additionally checks the 21-entity inventory, all-tier scores/tiers, matrix statuses, warnings, and deterministic PR-summary output.

## 9. Hardening Delta (2026-12-21)

- **Four-check gate matrix and fail-safe:** `riskScorer.ts` emits `gateChecks` for `blockers`, `adrFreshness`, `incidentHistory`, and `ownerSignOff` with `PASS | FAIL | UNAVAILABLE`, plus `warnings[]`; any `UNAVAILABLE` downgrades a would-be `SAFE_TO_SHIP` to `REVIEW_REQUIRED`. Mock fixtures cover all three tiers.
- **Live owner sign-off privacy:** `teamworkGraph.ts` reads up to 100 recent target-issue comments only when the target has component owners, matches the owner account ID and `\bshipguard\s+sign[-\s]?off\b` marker in memory, and returns only derived sign-off status. Failures mark `ownerSignOff` `UNAVAILABLE` with a warning. Disclosed in `PRIVACY.md` and `SECURITY.md`.
- **Deterministic sanitized PR summary:** `src/services/prSummary.ts` omits timestamps, sorts warnings, sanitizes workspace text, and escapes Markdown/table syntax; included in UI, MCP output, and ADF-safe contexts.
- **Duplicate mitigation guard:** `createMitigationSubtask` reads parent `subtasks`, normalizes summaries, returns an existing match with `alreadyExists: true` without writing, and exposes the reused key through UI, Rovo ADF, and MCP.
- **MCP annotations and enriched output:** `tools/list` includes read-only/idempotent/non-destructive/open-world hints; check output carries matrix, warnings, and `prSummaryMarkdown`; edge-case suite asserts both annotations and duplicate behavior with a stubbed Jira client.
- **Seeder and fixtures:** seeder idempotently creates/reuses `ARCH` + ADR-014, project `PROJ`, three components, six issues, the blocker link, and sign-off comments on `PROJ-101`/`PROJ-103`, falling through only on HTTP `404`. Mock workspace is 21 entities (10 Jira issues, 8 Confluence pages, 3 owners).

## 10. Manual / Organizational Checklist

- [ ] Rotate `SHIPGUARD_MCP_BEARER_TOKEN` (`development` + `production`), update local `mcp.json` privately, and regenerate/verify the webtrigger; scrub Git history or keep the repository private. Decide on author-email history. **Decision log 2026-12-18:** initially document only; after `gh repo view` showed the repository is PUBLIC, the owner chose token rotation instead of a visibility change. An attempt to switch visibility to private returned HTTP `404` (push but not admin). No history rewrite or force push was performed, and the agent has not read or rotated the token (secrets stay private to the owner). Forge CLI login became available on 2026-12-21 and v4.1.0 was deployed, but rotation is still required. H-01 stays OPEN until rotation is confirmed.
- [x] Forge CLI login (`DeVertoX`), `forge lint` exit `0`, `forge deploy -e development --non-interactive --approve MAJOR_VERSION_RULE` (v4.1.0, major version 4), install upgrades on both Jira and Confluence, `mcpEndpoint` webtrigger listing, and `SHIPGUARD_MCP_ENDPOINT_URL` set + redeploy completed 2026-12-21.
- [x] Live deploy accepted the removed `read:confluence-props` scope and remaining Confluence search scopes on the tenant (`MAJOR_VERSION_RULE` approved).
- [ ] Run authenticated live MCP smoke (`401` without auth; `initialize`, `tools/list`, `tools/call` `20 / BLOCKED / mock`; `notifications/initialized` `202`; annotations present; `gateChecks`/`warnings`/`prSummaryMarkdown` present). Unauthenticated `401` already verified on the live endpoint.
- [ ] Verify Jira panel shows `MOCK DEMO`, `20/100`, `BLOCKED`, verdict message, context warning, 4-check matrix `FAIL, FAIL, FAIL, PASS`, PR summary, safe links, and both write actions on a disposable issue; verify duplicate-reuse message on second mitigation click.
- [ ] Verify `PROJ-102` (`55/REVIEW_REQUIRED`, `PASS, PASS, FAIL, FAIL`, no sign-off) and `PROJ-103` (`100/SAFE_TO_SHIP`, all `PASS`, signed off) in the panel.
- [ ] Verify Rovo Agent `shipguard-agent` cites entities, labels data source, reports the matrix, and resists prompt-injection text in ticket content.
- [ ] Decide single-token write authorization (MCP write tool) or deploy a read-only variant.
- [ ] Review `iframe-resizer@4.4.5` postinstall script if policy requires.
- [ ] Optionally run seeder with live credentials (env-only) and re-test live mode; restore `SHIPGUARD_USE_MOCK_GRAPH=true` for the scripted demo.
- [ ] Record/upload the <5 minute video, complete Devpost fields, select track **Apps for Software Teams** and only bonus tracks **Best Agents** and **Best app with Atlassian MCP**, add collaborators, and submit before **December 22, 2026 @ 12:00 PM PT**.

---

## 11. Security Test Re-run & Decision Log (2026-12-21)

A fresh offline security pass was executed on branch `main` (HEAD `a9723f2`) after the hardening changes. No files were changed by the scan itself. Earlier 2026-12-18 pass was on branch `feat/ui-seeding-demo-kit` (HEAD `ffe28bd`) with 19 edge checks; the suite has since grown to 23 checks plus the 21-entity mock workspace verifier.

| Check | Command | Result |
|---|---|---|
| Dependency audit | `npm audit --audit-level=low` | `0 vulnerabilities` |
| Offline mock workspace | `SHIPGUARD_USE_MOCK_GRAPH=true node scripts/verify-mock-workspace.mjs` | `Mock workspace OK: 21 entities; PROJ-101 20/BLOCKED; PROJ-102 55/REVIEW_REQUIRED; PROJ-103 100/SAFE_TO_SHIP` |
| Offline edge-case suite | `SHIPGUARD_USE_MOCK_GRAPH=true SHIPGUARD_MCP_BEARER_TOKEN=<test-only> node scripts/verify-edge-cases.mjs` | `Edge-case checks passed: 23` (auth/protocol errors, annotations, enriched outputs, fail-safe downgrade, PR-summary sanitization, duplicate guard, validators, sanitizer) |
| Manifest validation | `require('@forge/manifest').validate(false, 'manifest.yml')` | `success: true`, `errors: []` |
| Current-tree secret scan | Redacted `git grep` over tracked files | Only intentional test literal `https://user:pass@example.com`, documented public contact email, and report commit SHAs; no real credential |
| Tracked sensitive files | `git ls-files mcp.json node_modules dist .env .forge` | Empty — none tracked at HEAD |
| Repository visibility | `gh repo view --json visibility,isPrivate` (earlier pass) | `PUBLIC`. `gh repo edit --visibility private` returned HTTP `404`; authenticated account has `push` but not `admin`, so the owner must change visibility or grant admin |
| Forge CLI | `forge whoami` / `forge lint` / `forge deploy list` / `forge install list` | Logged in as `DeVertoX`; lint exit `0`; deploy v4.1.0 (major 4) `Success`; Jira + Confluence `majorVersion 4 (Latest)`, `appVersion 4`, `Up-to-date` |

**Decision log:** the owner first chose **document only**, so no token rotation, history rewrite, force push, or secret-file read was performed during earlier passes. A later check showed the repository is actually **PUBLIC**, which raises the impact of H-01. An attempt to switch visibility to private failed with HTTP `404` because the authenticated GitHub account has push but not admin permission; the repository remains public. The owner then chose **token rotation** instead of a visibility change or history rewrite. Rotation of `SHIPGUARD_MCP_BEARER_TOKEN` in `development` and `production`, redeploy, and webtrigger updates must be executed by the owner privately; the agent does not read tokens. Forge CLI login became available on 2026-12-21 and v4.1.0 was deployed, but no token value was read, recorded, or exchanged in chat, Git, or docs, and the bearer token was not rotated by the agent. H-01 stays OPEN until rotation is verified with live smoke tests. The historical material remains in Git history, so visibility/scrubbing must be revisited before publication to a wider audience.

**Not covered in the latest automated pass:** authenticated live MCP smoke, live Rovo responses, and live owner sign-off comment detection still require manual checks (local `mcp.json` token is not read by scripts and currently has a different length from the encrypted Forge variable). The 2026-12-21 deployment verified `forge lint`, v4.1.0 deploy, both product upgrades, webtrigger listing, `SHIPGUARD_MCP_ENDPOINT_URL` update, and unauthenticated `401` on the live endpoint.
