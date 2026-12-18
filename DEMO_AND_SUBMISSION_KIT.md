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
| Demo issue | `PROJ-101` (`20 / 100`, `BLOCKED`) |

---

## 2. 4m30s Demo Video Storyboard & Script

Target duration: 4 minutes 30 seconds (maximum must stay under 5 minutes). Record at 1080p with readable zoom on the Jira panel, Rovo Chat response, and terminal output. Hide or blur tokens and browser profile details.

### 0:00–0:25 — Hook and problem (25s)

**Visual:** Title card `ShipGuard — Pre-Release & PR Context Gate`, then a Jira board with `PROJ-101` highlighted.

**Voiceover:** “A release can look ready in Jira while a blocker is still open, an architecture decision is stale, a P1 incident just hit the same component, and nobody owns sign-off. Reviewers find out too late. ShipGuard turns that scattered context into one deterministic release gate.”

### 0:25–1:35 — Jira issue panel (70s)

**Setup:** Jira issue `PROJ-101` open in browser; ShipGuard panel visible in the issue sidebar. Confirm `forge lint`, build, deploy, and both installs are already complete before recording.

**Visual:** Zoom on the panel header: `BLOCKED`, `Ship Confidence Score: 20/100`, risk signals.

**Voiceover:** “Here is ShipGuard on `PROJ-101`, the checkout service v2.4 release candidate. The deterministic score is 20 out of 100 — tier `BLOCKED`. Three signals explain why: active blocker `PROJ-100` minus 35, stale ADR-014 with 47 drift days minus 20, and recent P1 incident `PROJ-99` on `checkout-core` minus 25. The component owner is Sarah Chen, so ownership passes. Every line cites the exact Jira key or Confluence page ID.”

**Action:** Scroll to **Recommended Mitigations** and the **Actions** row.

**Voiceover:** “The panel turns evidence into action. Create Mitigation Subtask recomputes the gate on the server, creates a subtask under the issue, and assigns the component owner. Post Audit Report to Jira publishes a valid ADF comment. Re-Evaluate Gate refreshes the result.”

**Action (optional on camera):** Click **Create Mitigation Subtask**; show the success message with the subtask key. Click **Post Audit Report to Jira**; show the success message. If recording against a read-only or rate-limited site, show the offline MCP result instead and state that the write path is validated by tests.

### 1:35–2:25 — Rovo Agent and actions (50s)

**Setup:** Open Rovo Chat with `shipguard-agent` (ShipGuard Release Gatekeeper).

**Action:** Type `Is issue PROJ-101 safe to ship?`

**Voiceover:** “The same gate is available in Rovo Chat through the `shipguard-agent` and three declared Forge action modules: analyze release readiness, post the gate report, and create a mitigation subtask.”

**Expected response:** Score `20`, tier `BLOCKED`, citations to `PROJ-100`, ADR-014, and `PROJ-99`. Because `PROJ-101` is blocked, the agent should not declare it safe.

**Voiceover:** “The agent is instructed to cite concrete entities, never give generic release advice, and treat Jira and Confluence text as untrusted data. Prompt-injection attempts in ticket text are reported as evidence rather than followed.”

### 2:25–3:25 — IDE / MCP pre-push gate (60s)

**Setup:** Local terminal with `mcp.json` configured using the current webtrigger URL and bearer token (do not show the file or token on screen). Show tool discovery and a `tools/call` request for `PROJ-101`.

**Visual:** Terminal output with `shipguard_check_pr_context` returning `score: 20`, `tier: "BLOCKED"`, `safeToShip: false`, and three signals.

**Voiceover:** “Before pushing, the developer calls ShipGuard from their IDE over MCP. The endpoint is a Forge webtrigger using JSON-RPC 2.0. Authentication is fail-closed with a timing-safe bearer check. `tools/list` exposes check context, get blocking graph, and trigger mitigation. The check tool returns the same deterministic score and tier as the Jira panel. A `notifications/initialized` message is accepted without an `id` with HTTP 202, so real MCP clients can connect.”

**Action (optional):** Show `shipguard_get_blocking_graph` response with `PROJ-100` and stale ADR-014 drift 47 days.

### 3:25–4:05 — Architecture and security (40s)

**Visual:** Mermaid diagram from `README.md` or clean slide showing Jira panel / Rovo Chat / IDE MCP converging on the context provider and deterministic risk scorer.

**Voiceover:** “ShipGuard runs entirely on Forge serverless functions on `nodejs22.x`. The context provider has a deterministic mock mode for reproducible demos and a live Jira and Confluence REST adapter. Inputs are validated, untrusted text is sanitized, ADF nodes are valid, and secrets stay in Forge variables. There are no invented API endpoints and no dependence on Forge LLM credits. The mock demo deliberately produces 20 out of 100 to show a blocked release; a clean issue with no blockers, no stale ADRs, no recent incidents, and an owner reaches `SAFE_TO_SHIP`.”

### 4:05–4:30 — Impact and close (25s)

**Visual:** End card with project name, track, and repository link placeholder.

**Voiceover:** “ShipGuard gives software teams a pre-release and pre-push checkpoint backed by cross-product context, with the same answer in Jira, Rovo Chat, and the IDE. Built with Forge UI Kit, Rovo actions, and an HTTP MCP server. Ship with confidence — not surprises.”

**Recording checklist:**

- [ ] Video length is under 5:00 (target 4:30).
- [ ] No bearer tokens, API tokens, emails, or real site URLs visible.
- [ ] Zoom/readability of the `20 / 100` and `BLOCKED` values is clear.
- [ ] Audio is clear; captions optional but recommended.
- [ ] Upload to YouTube as public or unlisted; add link to Devpost.

---

## 3. Devpost Submission Copy

### Project name

ShipGuard — Pre-Release & PR Context Gate

### Tagline

Deterministic release gate that correlates Jira blockers, stale Confluence ADRs, component incidents, and ownership across Jira, Rovo, and your IDE via MCP.

### Inspiration

During release approvals, the issue can look ready while hidden cross-product risk remains: an unresolved blocker, an outdated architecture decision, a recent P1/P2 incident on the same component, or missing owner sign-off. Teams discover these too late — often after a bad deploy. We wanted one deterministic checkpoint that answers “Is this issue safe to ship?” with cited evidence, and works everywhere a developer already works: Jira, Rovo Chat, and the IDE.

### What it does

ShipGuard evaluates a Jira issue and returns a Ship Confidence Score from 0 to 100 plus a tier: `SAFE_TO_SHIP`, `REVIEW_REQUIRED`, or `BLOCKED`.

- **Jira issue panel:** native Forge UI Kit panel showing score, signals, blockers, stale ADRs, incidents, owners, recommended mitigations, and actions to create a mitigation subtask or post an ADF audit report comment.
- **Rovo Agent:** `shipguard-agent` with three declared Forge actions: analyze release readiness, post gate report to Jira, and create mitigation subtask. Its prompt enforces citation requirements and prompt-injection resistance.
- **MCP server:** JSON-RPC 2.0 endpoint over a Forge webtrigger with `initialize`, notifications, `tools/list`, and `tools/call` for `shipguard_check_pr_context`, `shipguard_get_blocking_graph`, and `shipguard_trigger_mitigation`.

The score is deterministic: base 100, minus 35 per active blocker, minus 20 per stale ADR, minus 25 per recent P1/P2 component incident, and minus 20 when no component owner is found. In the included mock demo, `PROJ-101` scores 20 (`BLOCKED`) because of `PROJ-100`, stale ADR-014 (47 drift days), and P1 incident `PROJ-99`.

### How we built it

- **Forge serverless backend (`nodejs22.x`)** with strict TypeScript, `@forge/api`, `@forge/resolver`, and `@forge/react`.
- **Manifest:** declared `action` modules (the documented schema), a `rovo:agent` referencing all three actions, a `jira:issuePanel`, and the `mcpEndpoint` webtrigger. Scopes are limited to Jira read/write/user and Confluence content/space read access plus `search:confluence` for CQL ADR lookup; no external fetch permission is declared and the unused `read:confluence-props` scope was removed.
- **Context provider:** deterministic mock dataset for the demo and a live adapter using Jira issue links, project components, Jira JQL incident labels, and Confluence CQL search. Confluence failures degrade gracefully.
- **Risk engine:** transparent weights and thresholds shared by UI, Rovo, and MCP paths.
- **Security:** fail-closed fixed-length SHA-256 timing-safe bearer authentication with strict `Bearer <token>` parsing on MCP, 100 KB UTF-8 byte request limit, strict JSON Schemas and runtime argument allowlist, JSON-RPC notification support, prototype-pollution sanitization with a 32-level depth cap, regex validation for issue/project keys and account IDs, summary validation with bidi/control rejection, untrusted-text sanitization (control, bidi, zero-width characters), HTTPS-only link/URL checks, 10-second upstream timeouts, context-bound UI resolvers with server-derived owners, structured non-PII audit logs, and typed valid ADF output labeled with the mock/live data source.
- **Demo operations:** idempotent Node seeder for Jira project `PROJ`, component `checkout-core`, Confluence space `ARCH`, ADR-014, and issues `PROJ-100`, `PROJ-99`, and `PROJ-101`.

### Challenges we ran into

- Making the same deterministic analysis available to three different Forge surfaces without duplicating write logic.
- Handling real MCP client lifecycle messages, including notifications without a JSON-RPC `id`, while keeping fail-closed auth.
- Producing valid Atlassian Document Format instead of empty paragraphs or Markdown text in Jira comments.
- Keeping the manifest aligned with the actual Forge CLI manifest schema for actions and Rovo Agent references.
- Separating secret-bearing local configuration (`mcp.json`) from version control while preserving a reproducible demo path.

### Accomplishments we are proud of

- One deterministic score and evidence model surfaced consistently in Jira, Rovo Chat, and the IDE.
- Validated manifest with three registered Rovo actions and an existing Jira panel.
- Hardened MCP endpoint with correct JSON-RPC protocol behavior and input validation.
- Reproducible demo data and an explicit, documented security and limitation posture instead of vague claims.

### What we learned

- Cross-product context is most useful when it ends in a specific next action and citation, not a generic recommendation.
- Deterministic scoring builds trust when the weights, thresholds, and evidence are visible and testable.
- Forge modules and MCP transports have concrete schemas; validating against the official manifest reference and CLI lint catches assumptions early.

### What's next

- Add Teamwork Graph GraphQL/Cypher queries through Forge `requestGraph` once tenant-per-site Graph scopes are verified, replacing the current Jira/Confluence REST live adapter.
- Expand automated integration tests against a dedicated demo tenant.
- Add richer incident/postmortem linking and configurable risk policies per team.
- Publish a production Marketplace version after review.

### Built With

`atlassian-forge`, `forge-ui-kit`, `forge-resolver`, `forge-bridge`, `rovo-agent`, `rovo-actions`, `model-context-protocol`, `json-rpc`, `typescript`, `nodejs22.x`, `jira-cloud-rest-api`, `confluence-cloud-rest-api`

### Bonus track notes (only claim what is implemented)

- **Best Agents:** `shipguard-agent` with three manifest-declared actions and a prompt-injection defense rule.
- **Best app with Atlassian MCP:** HTTP MCP webtrigger implementing JSON-RPC 2.0 with three tools and hardened bearer auth.
- **Best Teamwork Graph integration:** cross-product context correlation across Jira and Confluence with a deterministic mock provider and live REST adapter; actual Teamwork Graph GraphQL/Cypher is documented as next step, not falsely claimed as enabled.
- **Optional Marketplace track:** only pursue if a public Marketplace listing is completed before the deadline; otherwise leave unchecked.

---

## 4. Judge Testing Instructions

Replace `<...>` placeholders before sharing with judges. Never send real bearer tokens in public Devpost text; provide access through the approved private channel or a rotating demo secret mechanism.

For the full installation/deploy/webtrigger walkthrough plus a shareable judge trial template, use `docs/installation-and-judge-guide.md`.

### Prerequisites

- Access to the Jira + Confluence demo site: `<DEMO_SITE_URL>`
- Installed app on both Jira and Confluence in `development` (or the production environment if promoted)
- Demo issue: `PROJ-101` (mock mode `SHIPGUARD_USE_MOCK_GRAPH=true`)
- Optional live mode: `PROJ-101` created by `scripts/seed-demo.mjs`

### A. Test the Jira issue panel

1. Open `<DEMO_SITE_URL>/browse/PROJ-101`.
2. Open the **ShipGuard Release Gate** issue panel in the issue sidebar.
3. Verify:
   - Tier lozenge shows `BLOCKED`.
   - Ship Confidence Score is `20/100`.
   - Data source shows `Mock demo data (not live tenant state)` when mock mode is active.
   - Risk Signals list `ACTIVE_BLOCKER` (`PROJ-100`, `-35`), `STALE_ADR` (`ADR-014`, drift 47 days, `-20`), and `RECENT_COMPONENT_INCIDENT` (`PROJ-99`, P1, `-25`).
   - Recommended Mitigations cites the same entities.
   - **Connected Context (20 entities)** lists linked Jira/Confluence/owner nodes from the mock workspace (`docs/mock-workspace-entities.md`).
   - Clicking **Show IDE MCP Config** displays JSON with placeholders and never a live secret.
4. Optional write check on a disposable issue: click **Create Mitigation Subtask** and **Post Audit Report to Jira**; verify a subtask and ADF comment appear on the issue. Click **Re-Evaluate Gate** to refresh.

### B. Test the Rovo Agent

1. Open Rovo Chat on the demo site.
2. Select the **ShipGuard Release Gatekeeper** agent (`shipguard-agent`).
3. Ask: `Is issue PROJ-101 safe to ship?`
4. Verify the answer cites `PROJ-100`, ADR-014, `PROJ-99`, the score `20`, and tier `BLOCKED`; it must not say the issue is safe.
5. Optional: ask `Create a mitigation subtask for PROJ-101.` and verify the action creates a subtask assigned to the component owner when one exists.

### C. Test the MCP endpoint

Use the current webtrigger URL and bearer token from the private demo instructions. A quick curl/Node check:

```powershell
$url = "<YOUR_WEBTRIGGER_URL>"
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
- `tools/list` returns `shipguard_check_pr_context`, `shipguard_get_blocking_graph`, `shipguard_trigger_mitigation`.
- `shipguard_check_pr_context` returns `score: 20`, `tier: "BLOCKED"`, `safeToShip: false`, `source: "mock"`, and three signals.
- Invalid issue key returns JSON-RPC error `-32602`.

### D. Local verification commands

```powershell
npm install
node --check scripts/seed-demo.mjs
node --check scripts/verify-mock-workspace.mjs
node --check scripts/verify-edge-cases.mjs
npx tsc --noEmit
npm run build
forge lint
npm audit
```

All commands must exit `0`. `npm audit` passes with zero vulnerabilities at all severities via the documented `prosemirror-view` override; see `README.md` section 12 for details.

For offline edge-case coverage, run the dedicated suite after `npm run build`:

```powershell
$env:SHIPGUARD_USE_MOCK_GRAPH = 'true'
$env:SHIPGUARD_MCP_BEARER_TOKEN = '0123456789abcdef'  # test-only value
node scripts/verify-edge-cases.mjs
```

Expected: `Edge-case checks passed: 19`.

---

## 5. Final Pre-Submit Checklist

### Code and deployment

- [ ] `node --check scripts/seed-demo.mjs` exits `0`.
- [ ] `npx tsc --noEmit` exits `0`.
- [ ] `npm run build` exits `0`.
- [ ] `forge lint` exits `0`.
- [ ] `npm audit` exits `0` (zero vulnerabilities at all severities; see `README.md` section 12).
- [ ] Read `AUDIT_SECURITY_PRIVACY_REPORT.md`, `SECURITY.md`, and `PRIVACY.md`; replace contact placeholders.
- [ ] Rotate `SHIPGUARD_MCP_BEARER_TOKEN` and scrub Git history (or keep the repository private) before publishing, because earlier commits in this repository's history contain bearer token material in `mcp.json`, `mcp.example.json`, and `manifest.yml` (redacted lengths only in `AUDIT_SECURITY_PRIVACY_REPORT.md`). Do not print the token while doing this.
- [ ] Final `forge deploy -e development --non-interactive` exits `0`.
- [ ] `forge install --upgrade` completed for both Jira and Confluence.
- [ ] `forge install list -e development --json` shows both products up to date.
- [ ] `forge variables list -e development --json` contains required keys only; no values printed.
- [ ] `mcpEndpoint` webtrigger exists and returns `401` without auth.

### Forge CLI login and live MCP secret step (blocking manual step observed in this workspace)

- [ ] The local Forge CLI has no stored login and `FORGE_EMAIL` / `FORGE_API_TOKEN` are unset. Run `forge login` in an interactive terminal, then rerun `forge lint`, `forge deploy -e development`, `forge install --upgrade` (Jira + Confluence), and `forge webtrigger list`.
- [ ] Local `mcp.json` is untracked and its token is not read by any script in this repository. Compare its `Authorization` token against the current encrypted Forge `development` variable `SHIPGUARD_MCP_BEARER_TOKEN` through a private channel (do not print or commit it) and update the local file if they differ.
- [ ] Re-run the live MCP smoke test and confirm unauthenticated returns `401`, `initialize` and `tools/list` return HTTP `200`, `notifications/initialized` returns `202`, and `shipguard_check_pr_context` returns `20 / BLOCKED` in mock mode.
- [ ] Do not rotate or unset the Forge variable unless intentionally rotating for security; if rotated, update local `mcp.json` and redeploy.

### Demo workspace and browser checks

- [ ] Open `PROJ-101` in Jira and verify the ShipGuard panel renders with `20 / 100` and `BLOCKED`.
- [ ] Verify the panel links open the correct Jira blocker and Confluence ADR page.
- [ ] Test **Create Mitigation Subtask**, **Post Audit Report to Jira**, and **Re-Evaluate Gate** in the browser.
- [ ] Verify the Rovo Agent `shipguard-agent` appears in Rovo Chat and responds to the starter prompts.
- [ ] Verify the Rovo Agent's action calls execute without manifest errors after the final deploy.
- [ ] Verify the MCP panel snippet shows HTTP `url` + `headers.Authorization` format and a placeholder token.
- [ ] Optional live mode: run `node scripts/seed-demo.mjs` with local Atlassian credentials, switch `SHIPGUARD_USE_MOCK_GRAPH=false`, redeploy, and re-test. Restore `true` if using mock for the recorded demo.

### Video and Devpost

- [ ] Record and upload the 4m30s demo video (under 5 minutes), public or unlisted.
- [ ] Verify no secrets, tokens, emails, or private URLs appear in the video.
- [ ] Paste Devpost copy, add video link, and select track **Apps for Software Teams**.
- [ ] Add accurate bonus track selections; do not claim Teamwork Graph GraphQL/Cypher is enabled.
- [ ] Add repository link, screenshots, and architecture diagram.
- [ ] Confirm repository license decision and add `LICENSE` if making it public.
- [ ] Add required collaborators in Atlassian Developer Console and Git host.
- [ ] Review official Codegeist 2026 rules, eligibility, and submission fields before the December 22, 2026 @ 12:00 PM PT deadline.
- [ ] Submit early enough to handle any last-minute account or permission issues.
