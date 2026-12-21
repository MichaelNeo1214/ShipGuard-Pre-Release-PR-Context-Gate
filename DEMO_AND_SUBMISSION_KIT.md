# ShipGuard — Demo & Codegeist 2026 Submission Kit

This kit contains the 4m30s demo script, Devpost submission copy, judge testing instructions, and the final pre-submit checklist. Replace every `<PLACEHOLDER>` before publishing. Never include real tokens, API keys, local `mcp.json`, or private email addresses in the video, Devpost page, or repository.

---

## 1. Event Snapshot

| Item | Value |
|------|-------|
| Event | Codegeist 2026 |
| Track | Apps for Software Teams |
| Submission deadline | December 22, 2026 @ 12:00 PM PT |
| Winners announced | February 15, 2027 |
| Runtime | Forge `nodejs22.x` |
| Demo mode | `SHIPGUARD_USE_MOCK_GRAPH=true` |
| Primary demo issue | `PROJ-101` (`20 / 100`, `BLOCKED`) |
| Additional mock tiers | `PROJ-102` (`55 / 100`, `REVIEW_REQUIRED`), `PROJ-103` (`100 / 100`, `SAFE_TO_SHIP`) |
| Mock workspace | 21 linked entities: 10 Jira issues, 8 Confluence pages, 3 owners |

---

## 2. 4m30s Demo Video Storyboard & Script

Target duration: 4 minutes 30 seconds (maximum must stay under 5 minutes). Record at 1080p with readable zoom on the Jira panel, Rovo Chat response, and terminal output. Hide or blur tokens and browser profile details.

### 0:00–0:25 — Hook and problem (25s)

**Visual:** Title card `ShipGuard — Pre-Release & PR Context Gate`, then a Jira board with `PROJ-101` highlighted.

**Voiceover:** “A release can look ready in Jira while a blocker is still open, an architecture decision is stale, a P1 incident just hit the same component, and nobody has signed off on ownership. Reviewers find out too late. ShipGuard turns that scattered context into one deterministic release gate.”

### 0:25–1:35 — Jira issue panel (70s)

**Setup:** Jira issue `PROJ-101` open in browser; ShipGuard panel visible above Activity (open it before recording via the 9-dot `View app actions` grid icon → **ShipGuard Release Gate**, and open the panel once on `PROJ-102` and `PROJ-103` too so they stay expanded). Before recording, confirm `forge lint`, build, deploy, and both Jira + Confluence installs are complete on the current version.

**Visual:** Zoom on the panel header: `BLOCKED`, `MOCK DEMO`, `Ship Confidence Score: 20/100`. Then scroll to the verdict message, `Context Warnings`, `Release Gate Matrix (4 checks)`, and `PR Summary (Deterministic Markdown)`.

**Voiceover:** “Here is ShipGuard on `PROJ-101`, the checkout service v2.4 release candidate. The panel labels its data source `MOCK DEMO`, not live tenant state, and warns that it is reading deterministic fixtures. The deterministic score is 20 out of 100 — tier `BLOCKED`. Three signals explain why: active blocker `PROJ-100` minus 35, stale ADR-014 with 47 drift days minus 20, and recent P1 incident `PROJ-99` on `checkout-core` minus 25. The four-check gate matrix shows blockers FAIL, ADR freshness FAIL, incident history FAIL, and owner sign-off PASS because Sarah Chen signed off. Every line cites the exact Jira key or Confluence page ID.”

**Visual:** Scroll through `Risk Signals`, `Blocking Issues & Context Drift`, `Recommended Mitigations`, `Connected Context (21 entities)`, and the **Actions** row.

**Voiceover:** “The panel turns evidence into action. Create Mitigation Subtask recomputes the gate on the server, derives the owner server-side, and assigns the component owner. If the same normalized summary already exists, a duplicate guard returns the existing subtask with `alreadyExists: true` and performs no Jira write. Post Audit Report to Jira publishes a valid ADF comment with the matrix, warnings, and source label. Re-Evaluate Gate refreshes the result, and the panel can copy a deterministic, sanitized PR summary into a pull request or release description.”

**Action (on-camera):** **Create Mitigation Subtask** is safe to click (duplicate guard reuses existing `PROJ-109` for the same summary); show `Mitigation subtask created` or `Existing mitigation subtask reused` with its subtask key. **Re-Evaluate Gate** is also safe and refreshes the result. For **Post Audit Report to Jira**, do **not** click it again on `PROJ-101` (audit comment `84903` already exists and the button has no duplicate guard); instead scroll to existing comment `84903` in Activity or click it once on a different disposable issue. The panel also exposes a deterministic, sanitized PR summary for a pull request or release description.

### 1:35–2:25 — Rovo Agent and actions (50s)

**Setup:** Open Rovo Chat with `shipguard-agent` (ShipGuard Release Gatekeeper).

**Action:** Type `Is issue PROJ-101 safe to ship?`

**Voiceover:** “The same gate is available in Rovo Chat through the `shipguard-agent` and three declared Forge action modules: analyze release readiness, post the gate report, and create a mitigation subtask.”

**Expected & observed response (2026-12-22):** Score `20/100`, tier `BLOCKED`, citations to `PROJ-100`, `ADR-014` (47 days), and `PROJ-99` (P1 `checkout-core`), owner sign-off PASS for Sarah Chen, deductions `-35/-20/-25`, mitigations, and the four-check gate summary (blocker/ADR/incident FAIL, owner sign-off PASS). Because `PROJ-101` is blocked, the agent must not declare it safe. Observed caveat: Rovo's prose did not repeat the `MOCK DEMO` source label or Confluence page/account IDs (the label is always visible in the panel, MCP, and audit comment); if a `Please review → Post Gate Report to Jira` card appears first, click **Cancel** to avoid a duplicate comment.

**Voiceover:** “The agent is instructed to cite concrete entities, never give generic release advice, and treat Jira and Confluence text as untrusted data. Prompt-injection attempts in ticket text are reported as evidence rather than followed.”

**Optional (10s):** Ask `What blockers exist for PROJ-101?` or open `PROJ-102` / `PROJ-103` to show `REVIEW_REQUIRED` and `SAFE_TO_SHIP`.

### 2:25–3:25 — IDE / MCP pre-push gate (60s)

**Setup:** Local terminal with `mcp.json` configured using the current webtrigger URL and bearer token (do not show the file or token on screen). Show tool discovery and a `tools/call` request for `PROJ-101`.

**Visual:** `tools/list` output showing annotated tools, then `shipguard_check_pr_context` returning `score: 20`, `tier: "BLOCKED"`, `safeToShip: false`, `source: "mock"`, `gateChecks` with `FAIL, FAIL, FAIL, PASS`, `warnings`, and `prSummaryMarkdown`.

**Voiceover:** “Before pushing, the developer calls ShipGuard from their IDE over MCP. The endpoint is a Forge webtrigger using JSON-RPC 2.0. Authentication is fail-closed with a timing-safe bearer check. `tools/list` exposes check context, get blocking graph, and trigger mitigation with explicit tool annotations: read-only hints on the read tools, and idempotent, non-destructive hints backed by the duplicate mitigation guard. The check tool returns the same deterministic score, tier, matrix, warnings, and PR summary as the Jira panel. A `notifications/initialized` message is accepted without an `id` with HTTP 202, so real MCP clients can connect.”

**Action (optional):** Show `shipguard_get_blocking_graph` response with `PROJ-100` and stale ADR-014 drift 47 days.

### 3:25–4:05 — Architecture and security (40s)

**Visual:** Mermaid diagram from `README.md` or clean slide showing Jira panel / Rovo Chat / IDE MCP converging on the context provider and deterministic risk scorer.

**Voiceover:** “ShipGuard runs entirely on Forge serverless functions on `nodejs22.x`. The context provider has a deterministic mock mode for reproducible demos and a live Jira and Confluence REST adapter. Four checks feed a fail-safe matrix: if any lookup is unavailable, a would-be `SAFE_TO_SHIP` result is downgraded to `REVIEW_REQUIRED` so incomplete context cannot certify a release. Inputs are validated, untrusted text is sanitized, ADF nodes are valid, owner sign-off is read from owner-authored comments in memory only, and secrets stay in Forge variables. There are no invented API endpoints and no dependence on Forge LLM credits. The mock demo deliberately produces 20 out of 100 to show a blocked release, 55 for a review-tier issue, and 100 for a clean issue with no blockers, no stale ADRs, no recent incidents, and verified owner sign-off.”

### 4:05–4:30 — Impact and close (25s)

**Visual:** End card with project name, track, and repository link (`https://github.com/MichaelNeo1214/ShipGuard-Pre-Release-PR-Context-Gate`).

**Voiceover:** “ShipGuard gives software teams a pre-release and pre-push checkpoint backed by cross-product context, with the same answer in Jira, Rovo Chat, and the IDE. Built with Forge UI Kit, Rovo actions, and an HTTP MCP server. Ship with confidence — not surprises.”

**Recording checklist:**

- [ ] Video length is under 5:00 (target 4:30).
- [ ] No bearer tokens, API tokens, emails, or real site URLs visible.
- [ ] Zoom/readability of the `20 / 100`, `BLOCKED`, `MOCK DEMO`, matrix statuses, and PR summary is clear.
- [ ] Audio is clear; captions optional but recommended.
- [ ] Upload to YouTube as public or unlisted; add link to Devpost.

---

## 3. Devpost Submission Copy

### Project name

ShipGuard — Pre-Release & PR Context Gate

### Tagline

Deterministic release gate that correlates Jira blockers, stale Confluence ADRs, component incidents, and verified ownership across Jira, Rovo, and your IDE via MCP.

### Inspiration

During release approvals, the issue can look ready while hidden cross-product risk remains: an unresolved blocker, an outdated architecture decision, a recent P1/P2 incident on the same component, or missing owner sign-off. Teams discover these too late — often after a bad deploy. We wanted one deterministic checkpoint that answers “Is this issue safe to ship?” with cited evidence, and works everywhere a developer already works: Jira, Rovo Chat, and the IDE.

### What it does

ShipGuard evaluates a Jira issue and returns a Ship Confidence Score from 0 to 100 plus a tier: `SAFE_TO_SHIP` (80–100), `REVIEW_REQUIRED` (50–79), or `BLOCKED` (<50). It also returns a four-check `PASS | FAIL | UNAVAILABLE` gate matrix, explicit `warnings[]`, and a deterministic sanitized `prSummaryMarkdown` for pull-request or release descriptions. If any check is `UNAVAILABLE`, a would-be `SAFE_TO_SHIP` result is downgraded to `REVIEW_REQUIRED`.

- **Jira issue panel:** native Forge UI Kit panel showing `MOCK DEMO` / `LIVE WORKSPACE` source lozenges, score, verdict message, context warnings, four-check gate matrix, deterministic PR summary, risk signals, blockers, stale ADRs, incidents, owners with sign-off status, recommended mitigations, and actions to create a mitigation subtask or post an ADF audit report comment.
- **Rovo Agent:** `shipguard-agent` with three declared Forge actions: analyze release readiness, post gate report to Jira, and create mitigation subtask. Its prompt enforces citation requirements and prompt-injection resistance.
- **MCP server:** JSON-RPC 2.0 endpoint over a Forge webtrigger with `initialize`, notifications, `tools/list`, and `tools/call` for `shipguard_check_pr_context`, `shipguard_get_blocking_graph`, and `shipguard_trigger_mitigation`. Tools declare MCP annotations (`readOnlyHint` true for the two read tools, false for the trigger tool; all tools `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`).

The score is deterministic: base 100, minus 35 per active blocker, minus 20 per stale ADR (older than 30 days at issue creation), minus 25 per recent P1/P2 component incident (within 90 days), and minus 20 when a component owner is missing or has not recorded verified sign-off. In the included mock demo, `PROJ-101` scores 20 (`BLOCKED`) because of `PROJ-100`, stale ADR-014 (47 drift days), and P1 incident `PROJ-99`; its matrix is `FAIL, FAIL, FAIL, PASS` because Sarah Chen signed off. Mock fixtures also include `PROJ-102` (`55 / REVIEW_REQUIRED`, matrix `PASS, PASS, FAIL, FAIL`) and `PROJ-103` (`100 / SAFE_TO_SHIP`, all four checks `PASS`).

### How we built it

- **Forge serverless backend (`nodejs22.x`)** with strict TypeScript, `@forge/api`, `@forge/resolver`, and `@forge/react`.
- **Manifest:** declared `action` modules (the documented schema), a `rovo:agent` referencing all three actions, a `jira:issuePanel`, and the `mcpEndpoint` webtrigger. Scopes are limited to Jira read/write/user and Confluence content/space read access plus `search:confluence` for CQL ADR lookup; no external fetch permission is declared and the unused `read:confluence-props` scope was removed.
- **Context provider:** deterministic 21-entity mock dataset (10 Jira issues, 8 Confluence pages, 3 owners across `BLOCKED`, `REVIEW_REQUIRED`, and `SAFE_TO_SHIP` tiers) and a live adapter using Jira issue links, project components, Jira JQL incident labels, Confluence CQL search, and owner-authored Jira sign-off comments. Lookup failures degrade to `UNAVAILABLE` plus a warning instead of crashing or silently claiming safety.
- **Risk engine:** transparent weights and thresholds shared by UI, Rovo, and MCP paths, with the fail-safe tier downgrade and deterministic PR-summary builder in `src/services/prSummary.ts`.
- **Duplicate-safe mitigation writes:** `createMitigationSubtask` reads the parent issue's subtasks and returns an existing match with `alreadyExists: true` instead of creating a duplicate.
- **Security:** fail-closed fixed-length SHA-256 timing-safe bearer authentication with strict `Bearer <token>` parsing on MCP, 100 KB UTF-8 byte request limit, strict JSON Schemas and runtime argument allowlist, JSON-RPC notification support, prototype-pollution sanitization with a 32-level depth cap, regex validation for issue/project keys and account IDs, summary validation with bidi/control rejection, untrusted-text sanitization (control, bidi, zero-width characters, template markers), HTTPS-only link/URL checks, 10-second upstream timeouts, context-bound UI resolvers with server-derived owners, structured non-PII audit logs, and typed valid ADF output labeled with the mock/live data source.
- **Demo operations:** idempotent Node seeder for Jira project `PROJ`, components `checkout-core`, `merchant-ui`, `catalog-service`, and `auth-service`, Confluence space `ARCH`, ADR-014, issues `PROJ-99` through `PROJ-108` (sequential key alignment via temporary labeled spacers that are cleaned up), plus owner sign-off comments on `PROJ-101`, `PROJ-103`, and `PROJ-108`.

### Challenges we ran into

- Making the same deterministic analysis available to three different Forge surfaces without duplicating write logic.
- Handling real MCP client lifecycle messages, including notifications without a JSON-RPC `id`, while keeping fail-closed auth.
- Detecting live owner sign-off from Jira comments without storing or logging comment bodies or leaking personal data.
- Producing valid Atlassian Document Format instead of empty paragraphs or Markdown text in Jira comments.
- Keeping the manifest aligned with the actual Forge CLI manifest schema for actions and Rovo Agent references.
- Separating secret-bearing local configuration (`mcp.json`) from version control while preserving a reproducible demo path.

### Accomplishments we are proud of

- One deterministic score, four-check gate matrix, and evidence model surfaced consistently in Jira, Rovo Chat, and the IDE.
- Validated manifest with three registered Rovo actions and an existing Jira panel.
- Hardened MCP endpoint with correct JSON-RPC protocol behavior, tool annotations, enriched outputs, and duplicate-safe mitigation writes.
- Reproducible all-tier demo data and an explicit, documented security, privacy, and limitation posture instead of vague claims.

### What we learned

- Cross-product context is most useful when it ends in a specific next action and citation, not a generic recommendation.
- Deterministic scoring builds trust when the weights, thresholds, gate matrix, and evidence are visible and testable.
- Forge modules and MCP transports have concrete schemas; validating against the official manifest reference and CLI lint catches assumptions early.

### What's next

- Expand automated integration tests against a dedicated demo tenant, including live sign-off comment detection and Confluence CQL drift cases.
- Add richer incident/postmortem linking and configurable risk policies per team.
- Add an optional read-only MCP token variant and per-team risk templates.
- Add PR integration hooks that post `prSummaryMarkdown` directly to pull-request descriptions.

### Built With

`atlassian-forge`, `forge-ui-kit`, `forge-resolver`, `forge-bridge`, `rovo-agent`, `rovo-actions`, `model-context-protocol`, `json-rpc`, `typescript`, `nodejs22.x`, `jira-cloud-rest-api`, `confluence-cloud-rest-api`

### Bonus track notes (only claim what is implemented)

- **Best Agents:** `shipguard-agent` with three manifest-declared actions and a prompt-injection defense rule.
- **Best app with Atlassian MCP:** HTTP MCP webtrigger implementing JSON-RPC 2.0 with three annotated tools, enriched gadget output, duplicate-safe mitigation wiring, and hardened bearer auth.

Select only those two bonus tracks. Do not claim Teamwork Graph GraphQL/Cypher or Marketplace publishing.

---

## 4. Judge Testing Instructions

The demo site, App ID, and webtrigger URL below are already filled with the 2026-12-22 `development` values. Never send the real bearer token in public Devpost text or docs; provide it only through a private channel.

For the full installation/deploy/webtrigger walkthrough plus a shareable judge trial template, use `docs/installation-and-judge-guide.md`.

### Prerequisites

- Access to the Jira + Confluence demo site: `https://one-atlas-imab.atlassian.net`
- Installed app on both Jira and Confluence in `development` (v4.5.0, major version 4) and `production` (v2.1.0, major version 2), both `Up-to-date` on the demo site
- Demo issues: `PROJ-101` (blocked), `PROJ-102` (review), `PROJ-103` (safe) with mock mode `SHIPGUARD_USE_MOCK_GRAPH=true` in both environments
- Live-mode data already seeded by `scripts/seed-demo.mjs`; mock mode stays active for deterministic scores

### A. Test the Jira issue panel

1. Open `https://one-atlas-imab.atlassian.net/browse/PROJ-101`.
2. Open the panel: click the **9-dot grid icon** at the top-right of the issue header (`View app actions`) → **ShipGuard Release Gate**. The panel opens in the center column **above Activity** (not in the right sidebar). Jira hides app issue panels by default until selected from the Apps menu; the button is visible to users with Edit Issue permission. After a panel has been opened once on an issue, it normally stays open across refresh.
3. Wait 5–15 seconds for `Analyzing cross-product context for PROJ-101...` to finish, then verify for `PROJ-101`:
   - Header lozenges show `BLOCKED` and `MOCK DEMO`.
   - Ship Confidence Score is `20/100` · `Issue: PROJ-101`.
   - Data source line says `MOCK DEMO — deterministic fixture data, not live tenant state`.
   - Verdict `SectionMessage` reports `BLOCKED` with `3 failed and 0 unavailable checks across the four-check gate matrix.`
   - `Context Warnings` includes `MOCK DEMO: deterministic fixture data; no live Jira or Confluence records were read.`
   - **Release Gate Matrix (4 checks):** `FAIL` Blocking issues (`PROJ-100`), `FAIL` ADR freshness (page `123456789`, `ADR-014`, 47 drift days), `FAIL` Incident history (`PROJ-99`, P1, `checkout-core`), `PASS` Owner sign-off (Sarah Chen).
   - **PR Summary (Deterministic Markdown):** includes `## ShipGuard Pre-Release Gate: PROJ-101`, `**Verdict:** BLOCKED`, `**Source:** MOCK DEMO`, and the `Four-check gate matrix` table; no timestamp.
   - Risk Signals list `ACTIVE_BLOCKER` (`PROJ-100`, `-35`), `STALE_ADR` (`ADR-014`, drift 47 days, `-20`), and `RECENT_COMPONENT_INCIDENT` (`PROJ-99`, P1, `-25`).
   - Recommended Mitigations cite the same entities.
   - **Connected Context (21 entities)** lists 10 Jira issues, 8 Confluence pages, and 3 owners from the mock workspace (`docs/mock-workspace-entities.md`).
   - Clicking **Show IDE MCP Config** displays JSON with placeholders and never a live secret.
4. Open `PROJ-102` and `PROJ-103` to verify the other tiers:
   - `PROJ-102`: `55/100`, `REVIEW_REQUIRED`, matrix `PASS, PASS, FAIL, FAIL`, signals `RECENT_COMPONENT_INCIDENT -25` (`PROJ-105` P2 `merchant-ui`) and `MISSING_OWNER_SIGN_OFF -20`, owner Aisha Rahman `[no sign-off]`.
   - `PROJ-103`: `100/100`, `SAFE_TO_SHIP`, matrix `PASS, PASS, PASS, PASS`, no signals or mitigations, owner Aisha Rahman `[signed off]`.
5. Write-check notes: `PROJ-101` already has subtasks `PROJ-109` (panel) and `PROJ-110` (Rovo), and audit comment `84903`. **Create Mitigation Subtask** on `PROJ-101` safely reuses `PROJ-109` for the same summary (`existing mitigation subtask reused ... no new subtask created`). **Re-Evaluate Gate** safely refreshes the timestamp. **Post Audit Report to Jira** adds a new comment on every click and has no duplicate guard — do not click it again on `PROJ-101`; use a disposable issue if testing it. Rovo's action card **Create Mitigation Subtask** reuses `PROJ-110` when the same summary is confirmed and warns it already exists.

### B. Test the Rovo Agent

1. On a Jira issue page, click **Ask Rovo** at the top-right to open Rovo Chat.
2. Open the agent switcher in the Rovo panel header, search `ShipGuard`, and select the **ShipGuard Release Gatekeeper** agent (`shipguard-agent`, yellow icon; it may be listed twice — pick the first).
3. Ask: `Is issue PROJ-101 safe to ship?`
4. Observed on 2026-12-22: Rovo may first show a **Please review → Post Gate Report to Jira** card; click **Cancel** to avoid posting a duplicate comment. The final answer says `BLOCKED`, `20/100`, cites `PROJ-100`, `ADR-014` (47 days), `PROJ-99` (P1 `checkout-core`), owner sign-off PASS for Sarah Chen, deductions `-35/-20/-25`, and mitigations; it must not say the issue is safe. Rovo did not restate the `MOCK DEMO` label or Confluence page/account IDs in prose; the source label is always shown in the panel, MCP, and audit comment.
5. Optional follow-up prompts: `What blockers exist for PROJ-101?` (returned the same blocker/ADR/incident evidence and `20/100 BLOCKED`) and `Create a mitigation subtask for PROJ-101.` (creates `PROJ-110` with Rovo's summary; repeating the same prompt and confirming reuses `PROJ-110` — no duplicate).
6. Prompt-injection attempt: Rovo's platform refused the attempt with an Acceptable Use Policy message before the app ran; recorded as N/A for app-level handling.

### C. Test the MCP endpoint

Use the production webtrigger URL and bearer token from the private demo instructions (the same rotated 64-character bearer token is configured in both `development` and `production`). A quick PowerShell check (token placeholder shown; never record or publish the real value):

```powershell
$url = "https://6f96ab0a-d257-4064-af0e-a424630129c9.hello.atlassian-dev.net/x1/ASiHaPLzhR5mqTSlZxPtDfzfyIo"
$token = "<YOUR_SHIPGUARD_MCP_BEARER_TOKEN>"
$headers = @{ Authorization = "Bearer $token" }

$init = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
$notify = '{"jsonrpc":"2.0","method":"notifications/initialized"}'
$list = '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
$call = '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"shipguard_check_pr_context","arguments":{"issueKey":"PROJ-101"}}}'

Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $init
Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $notify
Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $list
Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $call
```

Expected:

- Unauthenticated request returns HTTP `401`.
- `initialize` returns `protocolVersion: 2024-11-05`.
- `notifications/initialized` returns HTTP `202` with empty body.
- `tools/list` returns `shipguard_check_pr_context`, `shipguard_get_blocking_graph`, `shipguard_trigger_mitigation` with strict JSON Schemas (`additionalProperties: false`) and annotations: read tools `readOnlyHint: true`, trigger tool `readOnlyHint: false`, all tools `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`.
- `shipguard_check_pr_context` returns `score: 20`, `tier: "BLOCKED"`, `safeToShip: false`, `source: "mock"`, four `gateChecks` (`FAIL, FAIL, FAIL, PASS`), `warnings` containing the mock warning, three signals, and deterministic `prSummaryMarkdown`.
- `shipguard_trigger_mitigation` for an existing normalized summary returns `alreadyExists: true` and creates no new subtask.
- Invalid issue key returns JSON-RPC error `-32602`.

### D. Local verification commands

Run in Windows PowerShell 5.1 as separate lines; verify `$LASTEXITCODE` after each:

```powershell
npm install
node --check scripts/seed-demo.mjs
node --check scripts/verify-mock-workspace.mjs
node --check scripts/verify-edge-cases.mjs
npx tsc --noEmit
npm run build
npm audit --audit-level=low
$env:SHIPGUARD_USE_MOCK_GRAPH = 'true'
node scripts/verify-mock-workspace.mjs
$env:SHIPGUARD_MCP_BEARER_TOKEN = '0123456789abcdef'  # test-only value
node scripts/verify-edge-cases.mjs
forge lint
```

All commands must exit `0`. `npm audit` passes with zero vulnerabilities at all severities via the documented `prosemirror-view` override; see `README.md` section 12 for details.

Expected key outputs:

- `verify-mock-workspace.mjs`: `Mock workspace OK: 21 entities; PROJ-101 20/BLOCKED; PROJ-102 55/REVIEW_REQUIRED; PROJ-103 100/SAFE_TO_SHIP`
- `verify-edge-cases.mjs`: `Edge-case checks passed: 23`
- `npm audit --audit-level=low`: `found 0 vulnerabilities`

---

## 5. Final Pre-Submit Checklist

### Code and deployment

- [x] `node --check scripts/seed-demo.mjs` exits `0`.
- [x] `node --check scripts/verify-mock-workspace.mjs` exits `0`.
- [x] `node --check scripts/verify-edge-cases.mjs` exits `0`.
- [x] `npx tsc --noEmit` exits `0`.
- [x] `npm run build` exits `0`.
- [x] `npm audit --audit-level=low` exits `0` (zero vulnerabilities at all severities; see `README.md` section 12).
- [x] Offline mock workspace verification exits `0` (`21 entities; PROJ-101 20/BLOCKED; PROJ-102 55/REVIEW_REQUIRED; PROJ-103 100/SAFE_TO_SHIP`).
- [x] Offline edge-case suite exits `0` (`Edge-case checks passed: 23`).
- [x] `@forge/manifest` `validate(false, 'manifest.yml')` returns `success: true`, `errors: []`.
- [x] `forge lint` exits `0`.
- [ ] Read `AUDIT_SECURITY_PRIVACY_REPORT.md`, `SECURITY.md`, and `PRIVACY.md`; LICENSE (MIT) and contacts are already in place.
- [x] Rotate `SHIPGUARD_MCP_BEARER_TOKEN` and verify: historical 32-character token from commit `9731725` returns HTTP `401`; current 64-character local bearer returns HTTP `200`; current token appears `0` times in 28 historical commits. No history rewrite was run; the revoked token string and historical author-email metadata remain in the public Git history (owner decision whether to scrub/squash). Never print a token.
- [x] Final `forge deploy -e development --non-interactive` exits `0` on the current hardened code (v4.5.0 deployed 2026-12-21, latest deploy `2026-12-21T13:35:42.788Z`, major version 4, `MAJOR_VERSION_RULE` approved).
- [x] `forge deploy -e production --non-interactive` exits `0`: production v2.1.0 deployed (latest deploy `2026-12-21T18:33:01.926Z`, major version 2), Jira + Confluence production installs `Up-to-date` (`majorVersion 2 (Latest)`, `appVersion 2`), production `mcpEndpoint` webtrigger and `SHIPGUARD_MCP_ENDPOINT_URL` set; live MCP smoke production passed.
- [x] `forge install --upgrade` completed for both Jira and Confluence (development and production).
- [x] `forge install list -e development --json` shows both products up to date (`majorVersion 4 (Latest)`, `appVersion 4`, `Up-to-date`); `forge install list -e production --json` shows both `majorVersion 2 (Latest)`, `appVersion 2`, `Up-to-date`.
- [x] `forge variables list -e development --json` and `forge variables list -e production --json` contain required keys only; no values printed (`SHIPGUARD_MCP_ENDPOINT_URL` and encrypted bearer set in both).
- [x] `mcpEndpoint` webtrigger exists in development and production and returns `401` without auth.

### Forge CLI login, deployment, and live MCP secret step

- [x] Forge CLI logged in as `DeVertoX`; `forge lint` exit `0`; deployed v4.5.0 to `development` (latest deploy `2026-12-21T13:35:42.788Z`, major version 4) and v2.1.0 to `production` (latest deploy `2026-12-21T18:33:01.926Z`, major version 2); `forge install --upgrade` completed for Jira + Confluence in both environments (`Up-to-date`); `forge webtrigger list` succeeded and `SHIPGUARD_MCP_ENDPOINT_URL` was set and redeployed in both.
- [x] Local `mcp.json` is untracked and its token is not read by scripts in this repository; token rotation is complete and the local bearer is aligned with the encrypted Forge `development` variable. Never print or commit it.
- [x] Re-ran the live MCP smoke test on development and production: unauthenticated returns `401`; `initialize` and `tools/list` return HTTP `200`; `notifications/initialized` returns `202`; `shipguard_check_pr_context` returns `20/BLOCKED/mock` for `PROJ-101` (with `gateChecks`, `warnings`, and `prSummaryMarkdown`); `PROJ-102` returns `55/REVIEW_REQUIRED`; `PROJ-103` returns `100/SAFE_TO_SHIP`; invalid issue key returns `-32602`; token is absent from responses.
- [x] Do not unset the Forge variable; if the token is rotated again, update local `mcp.json` privately and update the encrypted variable in both `development` and `production`, then redeploy both. The historical token is revoked (`401`); if history scrubbing is required by policy, decide separately. Production uses the same rotated bearer token as development; production webtrigger: `https://6f96ab0a-d257-4064-af0e-a424630129c9.hello.atlassian-dev.net/x1/ASiHaPLzhR5mqTSlZxPtDfzfyIo`.

### Demo workspace and browser checks

- [x] Open `PROJ-101` in Jira and verify the ShipGuard panel renders with `20 / 100`, `BLOCKED`, `MOCK DEMO`, verdict message, context warning, 4-check matrix, PR summary, and `Connected Context (21 entities)`.
- [x] Open `PROJ-102` (`55 / REVIEW_REQUIRED`) and `PROJ-103` (`100 / SAFE_TO_SHIP`) and verify their matrices, owner sign-off labels, and empty states.
- [x] Verify the panel links point to the correct Jira blocker (`PROJ-100`) and Confluence ADR page (`123456789`).
- [x] Test **Create Mitigation Subtask** (first click created `PROJ-109`, second click reused `PROJ-109`), **Post Audit Report to Jira** (ADF comment `84903`; do not repeat on `PROJ-101` to avoid a duplicate comment), and **Re-Evaluate Gate** (timestamp changed, score stayed `20 / BLOCKED`).
- [x] Verify the Rovo Agent `shipguard-agent` appears in Rovo Chat and responds to prompts with score, tier, blockers, and citations (`PROJ-100`, `ADR-014`, `PROJ-99`, Sarah Chen); Rovo did not restate the `MOCK DEMO` label in prose.
- [x] Verify Rovo Agent action calls execute without manifest errors: `Create a mitigation subtask for PROJ-101.` created `PROJ-110`; repeating the same prompt reused `PROJ-110` with no new subtask.
- [x] Verify the MCP panel snippet shows HTTP `url` + `headers.Authorization` format with the real webtrigger URL and only a placeholder token.
- [ ] Optional live mode: seeding is already complete, but `SHIPGUARD_USE_MOCK_GRAPH=true` remains active for the demo; switching to `false` and re-testing live mode is not required for submission (restore `true` if switched for a demo).

### Video and Devpost

- [ ] Record and upload the 4m30s demo video (under 5 minutes), public or unlisted.
- [ ] Verify no secrets, tokens, emails, or private URLs appear in the video.
- [ ] Paste Devpost copy, add video link, and select track **Apps for Software Teams**.
- [ ] Select only truthful bonus tracks: **Best Agents** and **Best app with Atlassian MCP**. Do not claim Teamwork Graph GraphQL/Cypher or Marketplace publishing.
- [ ] Add repository link, screenshots, and architecture diagram.
- [ ] Add required collaborators in Atlassian Developer Console and Git host.
- [ ] Review official Codegeist 2026 rules, eligibility, and submission fields before the December 22, 2026 @ 12:00 PM PT deadline.
- [ ] Submit early enough to handle any last-minute account or permission issues.
