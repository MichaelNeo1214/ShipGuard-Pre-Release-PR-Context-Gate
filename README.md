# ShipGuard — Pre-Release & PR Context Gate

ShipGuard is an Atlassian Forge app that gates Jira issue releases and pull requests on cross-product context. It aggregates blocking Jira work, Confluence Architecture Decision Record (ADR) drift, recent component incidents, and verified component-owner sign-off, then computes a deterministic **Ship Confidence Score (0–100)**, a four-check `PASS | FAIL | UNAVAILABLE` gate matrix, and risk tier (`SAFE_TO_SHIP`, `REVIEW_REQUIRED`, `BLOCKED`).

It exposes the same deterministic gate through three surfaces:

1. A native **Jira issue panel** built with Forge UI Kit.
2. A **Rovo Agent** (`shipguard-agent`) with three registered Forge actions.
3. An HTTP **MCP server** (JSON-RPC 2.0 over a Forge webtrigger) for local IDEs.

The app runs on Forge serverless functions (`nodejs22.x`). Scoring and policy enforcement are local TypeScript logic and do not depend on Forge LLM credits.

---

## 1. Project Snapshot

| Field | Value |
|-------|-------|
| Event | Codegeist 2026 |
| Category | Apps for Software Teams |
| Runtime | Forge `nodejs22.x` |
| App ID | `ari:cloud:ecosystem::app/6f96ab0a-d257-4064-af0e-a424630129c9` |
| Site | `https://one-atlas-imab.atlassian.net` |
| Deployed app version | `development`: `v4.5.0` (major version 4, latest deploy `2026-12-21T13:35:42.788Z`); `production`: `v2.1.0` (major version 2, latest deploy `2026-12-21T18:33:01.926Z`) |
| Production installations | Jira + Confluence on `https://one-atlas-imab.atlassian.net` (`Up-to-date`, `majorVersion 2 (Latest)`, `appVersion 2`) |
| Submission deadline | December 22, 2026 @ 12:00 PM PT |
| Winners announced | February 15, 2027 |
| Default demo mode | `SHIPGUARD_USE_MOCK_GRAPH=true` in `development` and `production` |
| Demo issue | `PROJ-101` (mock score `20 / 100`, tier `BLOCKED`) |

**Repository hygiene:** `mcp.json`, `.env*`, key/secret files, `node_modules/`, and `dist/` are ignored, and `mcp.json` is untracked from the Git index. Only source, config, docs, lockfile, and scripts belong in version control. See `SECURITY.md`, `PRIVACY.md`, and `AUDIT_SECURITY_PRIVACY_REPORT.md` for the security, privacy, and audit posture.

---

## 2. Problem Statement & Solution

Release approvals often look green in Jira while critical context is missing:

- An unresolved upstream Jira blocker is still open.
- A linked Confluence ADR has not been updated for more than 30 days before the release ticket was created.
- A P1/P2 incident recently affected the same component.
- No component owner is assigned, or no owner has recorded verified sign-off.
- Upstream context cannot be read, so a gate check is `UNAVAILABLE` and certification cannot be assumed.

ShipGuard turns those signals into one deterministic gate result with explicit evidence citations, a four-check matrix, context warnings, and actionable mitigations. Every signal and mitigation cites a Jira issue key, Confluence page ID, incident key, or owner account ID. It also produces a deterministic, sanitized `prSummaryMarkdown` for pull-request or release descriptions.

### What is implemented

- Cross-product context aggregation with a deterministic mock provider for demos (21 linked entities covering all three tiers) and a live Jira/Confluence REST provider.
- A deterministic weighted risk scorer with clamped 0–100 scoring, three explicit tiers, a four-check `PASS | FAIL | UNAVAILABLE` gate matrix, `warnings[]`, and fail-safe downgrade of `SAFE_TO_SHIP` when any check is `UNAVAILABLE`.
- Verified owner sign-off: deterministic mock fixtures plus live detection of owner-authored Jira comments containing the `ShipGuard sign-off` marker.
- A Forge UI Kit Jira issue panel with source labels, verdict message, warnings, gate matrix, deterministic PR summary, evidence, mitigations, actions, and an MCP config viewer.
- A Rovo Agent and three declared `action` modules in `manifest.yml`.
- A hardened MCP server with fail-closed bearer authentication, validation, payload limits, JSON-RPC 2.0 notification support, tool annotations, enriched outputs, and duplicate-safe mitigation writes (`alreadyExists`).

### Scope boundaries

- Live mode uses standard Jira REST and Confluence REST APIs through `@forge/api`. It does **not** call an invented Teamwork Graph REST endpoint.
- The manifest does not declare Teamwork Graph GraphQL/Cypher scopes. Forge's documented `requestGraph` is a possible future replacement for the live provider after the tenant's Graph scopes are verified.
- Mock mode is the default for the seeded demo so the `PROJ-101` narrative is deterministic regardless of live workspace timing.

---

## 3. Feature Inventory

### Context provider (`src/services/teamworkGraph.ts`)

| Capability | Mock mode (`SHIPGUARD_USE_MOCK_GRAPH=true`) | Live mode (`false`) |
|------------|----------------------------------------------|---------------------|
| Target issue | Deterministic fixtures: `PROJ-101` (`BLOCKED`), `PROJ-102` (`REVIEW_REQUIRED`), `PROJ-103` (`SAFE_TO_SHIP`) | `GET /rest/api/3/issue/{issueKey}` |
| Blockers | `PROJ-100` upstream active + `PROJ-104` Done for `PROJ-101` | Jira `issuelinks` with `Blocks` link type; mirrors upstream/downstream status |
| ADR pages | `ADR-014` stale by 47 days; runbook and fresh pages current | Confluence CQL `text ~ "ISSUE-KEY"` search; issue key matched in title or body; lookup failure marks `adrFreshness` `UNAVAILABLE` |
| Context drift | ADR last modified >30 days before ticket creation | `ticketCreated - pageLastModified` in days; stale only when page is an ADR and drift >30 days |
| Incidents | `PROJ-99` P1 on `checkout-core`, `PROJ-105` P2 on `merchant-ui` | Jira JQL `labels = "shipguard-incident"` within 90 days; severity/component parsed from labels; lookup failure marks `incidentHistory` `UNAVAILABLE` |
| Owners | Sarah Chen (`checkout-core`, signed off for `PROJ-101`), Daniel Park (`auth-service`, signed off for `PROJ-108`), Aisha Rahman (`merchant-ui`, `catalog-service`, signed off for `PROJ-103`) | Jira component leads for components on the target issue; sign-off verified from owner-authored target-issue comments containing `ShipGuard sign-off`; failures mark `ownerSignOff` `UNAVAILABLE` |
| Linked entities | 21 mock nodes (10 Jira issues, 8 Confluence pages, 3 owners) exposed to the panel | Live mode derives entities from Jira/Confluence REST; no flat graph list is emitted |

All Jira/Confluence text fields — including status names, component names, incident text, owner display names, and extracted comment text used for sign-off matching — pass through `sanitizeUntrustedText()` before leaving the provider. It strips C0/C1 controls, Unicode bidi overrides and zero-width characters, neutralizes template markers, and truncates to 10,000 characters. Upstream REST calls use a 10-second timeout. Confluence, incident, owner, or sign-off-comment lookup failures do not crash the gate: they append a `warnings[]` entry and mark the corresponding gate check `UNAVAILABLE` so the result is never silently presented as complete.

### Risk engine (`src/services/riskScorer.ts`)

- Base score `100`; per-signal deductions and clamped 0–100 total.
- Deterministic tier selection and four-check gate matrix (`blockers`, `adrFreshness`, `incidentHistory`, `ownerSignOff` with `PASS`, `FAIL`, or `UNAVAILABLE`).
- Fail-safe certification: any `UNAVAILABLE` check downgrades a would-be `SAFE_TO_SHIP` result to `REVIEW_REQUIRED`, while available deductions still apply.
- Mitigation generation with citations and owner account IDs.
- Deterministic sanitized `prSummaryMarkdown` (no timestamps) included in the UI, MCP check output, and available for copy into a PR or release description.
- Server-side recomputation in the UI resolver and MCP tool paths; client-supplied score/analysis and owner payloads are never trusted.
- Explicit `source` (`mock` or `live`) and `warnings[]` on every `GateAnalysisResult`, surfaced in the UI, ADF report, MCP responses, and PR summary.

### Jira issue panel (`src/frontend/index.tsx`, `src/resolvers/uiBridge.ts`)

- Detects the current issue key from Forge issue context.
- Shows tier lozenge, `MOCK DEMO` / `LIVE WORKSPACE` source lozenge and data-source line, score, evaluation time, verdict `SectionMessage`, context warnings, the four-check **Release Gate Matrix**, deterministic **PR Summary (Deterministic Markdown)**, risk signals, active blockers, stale ADRs, incidents, owners with signed-off status, and mitigations.
- Validates links before rendering them; only plain HTTPS URLs become clickable.
- Actions: **Create Mitigation Subtask** (reuses an existing same-summary subtask and reports that no new subtask was created), **Post Audit Report to Jira**, **Re-Evaluate Gate**, **Show/Hide IDE MCP Config**.
- Resolver contract (every resolver is bound to the Forge issue context when present):

| Resolver | Payload | Behavior |
|----------|---------|----------|
| `getGateAnalysis` | `{ issueKey? }` | Requires a matching issue context when present; scores risk and returns `GateAnalysisResult` with matrix, warnings, PR summary, and source |
| `executeMitigation` | `{ parentIssueKey?, ownerAccountId? }` | Requires a matching context; ignores client-supplied owner, recomputes server-side, derives owner from analysis, delegates to `createMitigationSubtask`, returns `alreadyExists` |
| `postReportToJira` | `{ issueKey? }` | Requires a matching context; validates input and posts a valid ADF audit comment with source label, gate checks, warnings, signals, mitigations, and evidence summary |
| `getMcpConfigSnippet` | — | Returns HTTP `url` + `headers.Authorization` snippet with a token placeholder; non-HTTPS endpoint values fall back to the placeholder |

### Rovo Agent and actions (`manifest.yml`, `src/rovo/actions.ts`)

| Action key | Verb | Function | Inputs |
|------------|------|----------|--------|
| `shipguard-analyze-release-readiness` | `GET` | `analyzeReleaseReadiness` | `issueKey` (required) |
| `shipguard-post-gate-report-to-jira` | `CREATE` | `postGateReportToJira` | `issueKey` (required) |
| `shipguard-create-mitigation-subtask` | `CREATE` | `createMitigationSubtask` | `parentIssueKey` (required), `summary` (required), `ownerAccountId` (optional) |

The `rovo:agent` module references all three action keys in `actions:` and includes a prompt-injection defense rule that treats Jira/Confluence summaries, comments, and page text as untrusted data. ADF output uses real heading, paragraph, bullet-list, and list-item nodes — no empty paragraphs or Markdown literals — and includes the `MOCK DEMO` / `LIVE WORKSPACE` source label, gate check list, context warnings, risk signals, mitigations, and evidence summary.

### MCP server (`src/mcp/server.ts`)

| Method | Behavior |
|--------|----------|
| `initialize` | Returns `protocolVersion: 2024-11-05`, tools capability, server info |
| `notifications/initialized` | JSON-RPC notification without `id` accepted with HTTP `202` and empty body |
| Any notification without `id` | Acknowledged with HTTP `202` and no JSON-RPC response |
| `tools/list` | Returns the three ShipGuard tools with strict JSON Schemas (`additionalProperties: false`, `pattern`, `minLength`, `maxLength`) and explicit annotations (`readOnlyHint`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`) |
| `tools/call` | Dispatches to `shipguard_check_pr_context`, `shipguard_get_blocking_graph`, or `shipguard_trigger_mitigation`; runtime argument allowlist rejects unknown keys |

| MCP tool | Arguments | Annotations | Result |
|----------|-----------|-------------|--------|
| `shipguard_check_pr_context` | `issueKey` | `readOnlyHint: true` | Issue key, score, tier, `safeToShip`, source, `gateChecks`, `warnings`, signals, mitigations, deterministic `prSummaryMarkdown`, `generatedAt` |
| `shipguard_get_blocking_graph` | `issueKey` | `readOnlyHint: true` | Active blockers, stale ADRs, `warnings`, `unavailableChecks`, source |
| `shipguard_trigger_mitigation` | `parentIssueKey`, `summary`, `ownerAccountId?` | `readOnlyHint: false` | Creates or reuses subtask through `createMitigationSubtask`; returns `subtaskKey`, `success`, `alreadyExists`, score, tier, source |

`shipguard_trigger_mitigation` delegates write logic to the existing validated action instead of duplicating Jira issue creation. Its `idempotentHint: true` is backed by the duplicate guard: repeating the same normalized summary returns the existing subtask with `alreadyExists: true` and no new Jira issue.

---

## 4. Architecture & Data Flow

```mermaid
flowchart LR
    subgraph Clients
        IDE["Local IDE MCP client"]
        PANEL["Jira issue panel"]
        ROVO["Rovo Chat"]
    end

    subgraph Forge["Forge functions (nodejs22.x)"]
        MCP["mcpHandler webtrigger"]
        RES["uiResolver"]
        ACT["Rovo actions"]
        GRAPH["Context provider"]
        SCORE["Deterministic risk scorer"]
    end

    subgraph Atlassian["Atlassian APIs"]
        JIRA["Jira REST"]
        CONF["Confluence REST"]
        MOCK["Mock context provider"]
    end

    IDE -->|JSON-RPC 2.0 + Bearer| MCP
    PANEL -->|invoke| RES
    ROVO -->|actions| ACT

    MCP --> SCORE
    RES --> GRAPH
    ACT --> GRAPH
    MCP --> GRAPH
    GRAPH --> SCORE
    GRAPH --> JIRA
    GRAPH --> CONF
    GRAPH --> MOCK
    ACT --> JIRA
    ACT --> CONF
```

Data flow for an analysis:

1. Validate the Jira issue key with `^[A-Z][A-Z0-9]{1,9}-\d{1,8}$`.
2. Fetch or construct `TeamworkGraphContext`, collecting available warnings and `unavailableChecks`.
3. Compute signals, four-check matrix, mitigations, and sanitized PR summary in `scoreRisk()`; downgrade `SAFE_TO_SHIP` to `REVIEW_REQUIRED` if any check is `UNAVAILABLE`.
4. Return the same `GateAnalysisResult` shape to the panel, Rovo action, or MCP client.
5. For write actions, re-validate all inputs, reuse same-summary existing subtasks when present, and check HTTP response status before reporting success.

---

## 5. Tech Stack & Repository Layout

### Tech stack

| Layer | Package / Tool | Version in `package.json` / `package-lock.json` |
|-------|----------------|--------------------------------------------------|
| Runtime | Forge | `nodejs22.x` |
| Language | TypeScript | `^5.4.0` (lockfile resolved `5.9.3`) |
| Forge API | `@forge/api` | `^8.6.1` |
| Forge UI Kit | `@forge/react` | `^12.6.2` |
| Forge Bridge | `@forge/bridge` | `^7.5.1` |
| Forge Resolver | `@forge/resolver` | `^1.6.1` |
| Node types | `@types/node` | `^20.11.0` |
| Dependency override | `prosemirror-view` | `1.44.4` via `package.json#overrides` |
| Lint/CLI | Forge CLI | `forge lint`, `forge deploy`, `forge install`, `forge variables` (logged in; `development` v4.5.0 and `production` v2.1.0 deployed/installed) |
| Seeder | Node ES module | `scripts/seed-demo.mjs` |

### Repository tree

```text
.
├── manifest.yml
├── package.json
├── package-lock.json
├── tsconfig.json
├── mcp.example.json
├── .gitignore
├── README.md
├── LICENSE
├── DEMO_AND_SUBMISSION_KIT.md
├── SECURITY.md
├── PRIVACY.md
├── AUDIT_SECURITY_PRIVACY_REPORT.md
├── docs/
│   ├── ux-wireframe-flow.md
│   ├── mock-workspace-entities.md
│   └── installation-and-judge-guide.md
├── FINAL_SUBMISSION_CHECKLIST.md
├── scripts/
│   ├── seed-demo.mjs
│   ├── verify-mock-workspace.mjs
│   └── verify-edge-cases.mjs
└── src/
    ├── index.ts
    ├── config/constants.ts
    ├── types/shipguard.ts
    ├── utils/inputValidation.ts
    ├── utils/auditLog.ts
    ├── services/teamworkGraph.ts
    ├── services/riskScorer.ts
    ├── services/prSummary.ts
    ├── rovo/actions.ts
    ├── mcp/server.ts
    ├── resolvers/uiBridge.ts
    └── frontend/index.tsx
```

Generated `dist/`, installed `node_modules/`, local `mcp.json`, and `.env*` files are not tracked.

---

## 6. Deterministic Risk Model

| Signal | Deduction | Condition | Evidence |
|--------|-----------|-----------|----------|
| `ACTIVE_BLOCKER` | `-35` per issue | Linked blocking issue is not in a Done status category | Jira issue key, summary, status, direction |
| `STALE_ADR` | `-20` per page | Confluence ADR was last modified more than 30 days before the target ticket was created | Page ID, title, drift days |
| `RECENT_COMPONENT_INCIDENT` | `-25` per incident | P1/P2 incident on a target component within 90 days | Incident key, summary, severity, component |
| `MISSING_OWNER_SIGN_OFF` | `-20` | No component owner is assigned, or no component owner has verified sign-off (`signedOffFor` includes the target issue key; live mode requires an owner-authored Jira comment containing `ShipGuard sign-off`) | Target issue key, owners, components, sign-off status |

- Base score: `100`.
- Total: `clamp(100 + sum(deductions), 0, 100)`, excluding checks marked `UNAVAILABLE` from deductions.
- Four-check gate matrix (`gateChecks`): `blockers`, `adrFreshness`, `incidentHistory`, `ownerSignOff`, each `PASS`, `FAIL`, or `UNAVAILABLE`.
- Fail-safe tier rule: if any check is `UNAVAILABLE`, a score that would otherwise be `SAFE_TO_SHIP` is downgraded to `REVIEW_REQUIRED`.
- Tiers:
  - `SAFE_TO_SHIP`: score `>= 80` and no `UNAVAILABLE` checks
  - `REVIEW_REQUIRED`: score `50–79`, or any `UNAVAILABLE` check on a would-be safe result
  - `BLOCKED`: score `< 50`
- Deterministic PR summary: `buildPrSummaryMarkdown()` in `src/services/prSummary.ts` sanitizes workspace text, escapes Markdown/table syntax, omits timestamps, sorts warnings, and emits the verdict, score, source label, four-check matrix, signals, warnings, and mitigations.

### Mock tier fixtures

| Issue | Score | Tier | Signals | Gate matrix (`blockers`, `adrFreshness`, `incidentHistory`, `ownerSignOff`) |
|-------|-------|------|---------|-----------------------------------------------------------------------------|
| `PROJ-101` | `20` | `BLOCKED` | `ACTIVE_BLOCKER -35`, `STALE_ADR -20`, `RECENT_COMPONENT_INCIDENT -25` | `FAIL, FAIL, FAIL, PASS` (Sarah Chen signed off) |
| `PROJ-102` | `55` | `REVIEW_REQUIRED` | `RECENT_COMPONENT_INCIDENT -25` (`PROJ-105` P2 `merchant-ui`), `MISSING_OWNER_SIGN_OFF -20` | `PASS, PASS, FAIL, FAIL` |
| `PROJ-103` | `100` | `SAFE_TO_SHIP` | none | `PASS, PASS, PASS, PASS` (Aisha Rahman signed off) |

Constants live in `src/config/constants.ts` and types in `src/types/shipguard.ts`.

---

## 7. Rovo Agent & Actions

`manifest.yml` declares:

- Three `action:` modules (the documented Forge manifest key; the CLI validates this schema).
- One `rovo:agent` module named **ShipGuard Release Gatekeeper**.
- The agent's `actions:` list references all three action keys.
- The prompt forbids generic advice, requires citing concrete entities and the deterministic score/tier, and treats Jira/Confluence content as untrusted data.

Actions validate primitive inputs before mutation:

- Issue keys use `requireValidIssueKey`.
- Project keys use `requireValidProjectKey`.
- Summaries are trimmed, single-line, non-empty, and capped at 255 characters.
- Owner account IDs are format-checked before assignment.
- Subtask issue type IDs are resolved dynamically from the project's issue types (`subtask: true` or `hierarchyLevel: -1`) instead of hardcoding `Sub-task`.
- When `ownerAccountId` is omitted, the action resolves the primary component owner from the context provider and validates the account ID; if that fails, the subtask is created unassigned instead of failing.
- Parent issue existence and required response fields are checked before creation.
- Jira HTTP responses are checked for success before returning IDs.
- Duplicate mitigation guard: `createMitigationSubtask` reads the parent issue's `subtasks`, compares normalized summaries (trimmed, case-insensitive, collapsed whitespace), and returns the existing subtask with `alreadyExists: true` without performing a Jira write. The UI, ADF, and MCP surfaces report the reused key; MCP `idempotentHint: true` is backed by this guard.

Example Rovo prompts:

- `Is issue PROJ-101 safe to ship?`
- `What blockers exist for PROJ-101?`
- `Create a mitigation subtask for PROJ-101.`

---

## 8. MCP Server & IDE Integration

### Manifest and endpoint

- `mcpHandler` is exposed as Forge function `mcpHandler` and webtrigger key `mcpEndpoint`.
- Create/read the webtrigger URL with `forge webtrigger create` or `forge webtrigger list`.
- Client configuration uses HTTP transport (`url` + `headers.Authorization`), matching `mcp.example.json`:

```json
{
  "servers": {
    "shipguard": {
      "url": "<YOUR_MCP_WEBTRIGGER_URL>",
      "headers": {
        "Authorization": "Bearer <YOUR_SHIPGUARD_MCP_BEARER_TOKEN>"
      }
    }
  }
}
```

The UI resolver returns this same shape and never returns the live bearer token. If `SHIPGUARD_MCP_ENDPOINT_URL` is not configured, the snippet keeps the `<YOUR_MCP_WEBTRIGGER_URL>` placeholder.

### Protocol behavior

- Unauthenticated, missing/short/invalid configured token, malformed `Bearer <token>`, extra whitespace/trailing tokens, or query-string-only tokens: HTTP `401`.
- Fixed-length SHA-256 hash comparison with `crypto.timingSafeEqual`; header lookup is case-insensitive; tokens must be at least 16 visible ASCII characters.
- Notification without `id` (for example `notifications/initialized`): HTTP `202`, empty body.
- `initialize` / `tools/list` / successful `tools/call`: HTTP `200` JSON-RPC envelope.
- Invalid tool name, unexpected/missing/invalid tool arguments, unknown method: JSON-RPC error `-32602` / `-32601`; error messages do not echo untrusted names.
- Parse error or invalid JSON-RPC envelope: HTTP `400`, `-32700` / `-32600`; body over 100 KB (UTF-8 byte length): HTTP `413`.
- Tool runtime failures in `tools/call` are returned as MCP tool results with `isError: true` and a generic message.
- Unexpected internal failures return a generic `-32603` error without stack traces, tokens, or environment values.
- Structured audit logs record surface, static action/tool name, outcome, status code, and error category — never tokens, headers, issue keys, account IDs, or ticket text.

### Smoke test example (PowerShell)

```powershell
$url = "<YOUR_MCP_WEBTRIGGER_URL>"
$token = "<YOUR_SHIPGUARD_MCP_BEARER_TOKEN>"
$headers = @{ Authorization = "Bearer $token" }

$init = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
$list = '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
$check = '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"shipguard_check_pr_context","arguments":{"issueKey":"PROJ-101"}}}'

Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $init
Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $list
Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $check
```

Expected in mock mode: `initialize` returns protocol `2024-11-05`; `tools/list` returns all three tools with annotations; `shipguard_check_pr_context` returns `score: 20`, `tier: "BLOCKED"`, `source: "mock"`, four `gateChecks` (`FAIL, FAIL, FAIL, PASS`), `warnings`, and deterministic `prSummaryMarkdown`.

---

## 9. Setup, Configuration & Deployment

### Prerequisites

- Node.js 20+ and npm.
- Forge CLI installed and authenticated (`forge login`).
- A Jira Cloud and Confluence Cloud site on the same Atlassian tenant.
- A registered Forge app with its own app ID already in `manifest.yml`.

### Local checks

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

Each command must exit with code `0` before deployment (verify `$LASTEXITCODE` in Windows PowerShell 5.1 after external commands). `npm audit` reports `0` vulnerabilities at all severities (low, moderate, high, critical); see section 12 for the `prosemirror-view` override. `forge lint` requires an authenticated Forge CLI.

### Environment variables

Set values in the Forge `development` environment, never in source files:

| Variable | Required | Encrypted | Notes |
|----------|----------|-----------|-------|
| `SHIPGUARD_JIRA_BASE_URL` | Yes | No | Jira site base URL, for example `https://<YOUR_SITE>` |
| `SHIPGUARD_CONFLUENCE_BASE_URL` | Yes | No | Confluence site base URL, for example `https://<YOUR_SITE>` |
| `SHIPGUARD_USE_MOCK_GRAPH` | Yes | No | Exact `true` for deterministic demo data; any other value (including unset/typo) uses live Jira/Confluence REST context — there is no silent mock fallback |
| `SHIPGUARD_MCP_BEARER_TOKEN` | Yes | Yes | Minimum 16 characters; set through Forge's interactive encrypted variable prompt and never commit or print it |
| `SHIPGUARD_MCP_ENDPOINT_URL` | No | No | Public webtrigger URL used only for the UI snippet; omitted means placeholder |

Example commands (do not put the token value in a visible command argument):

```powershell
forge variables set -e development SHIPGUARD_JIRA_BASE_URL "https://<YOUR_SITE>"
forge variables set -e development SHIPGUARD_CONFLUENCE_BASE_URL "https://<YOUR_SITE>"
forge variables set -e development SHIPGUARD_USE_MOCK_GRAPH true
forge variables set -e development SHIPGUARD_MCP_ENDPOINT_URL "<YOUR_WEBTRIGGER_URL>"
forge variables set -e development SHIPGUARD_MCP_BEARER_TOKEN
```

Verify keys only, without printing secret values:

```powershell
forge variables list -e development --json
```

### Deploy and install both products

```powershell
npm run build
forge deploy -e development --non-interactive

$site = "https://<YOUR_SITE>"
forge install --upgrade -e development -s $site -p Jira --non-interactive --confirm-scopes
forge install --upgrade -e development -s $site -p Confluence --non-interactive --confirm-scopes
```

Installing on Jira alone is not sufficient: Confluence content queries require the app installation on Confluence as well. If a scope is added to an already-deployed app, Forge requires major-version approval: add `--approve MAJOR_VERSION_RULE` to the deploy command and rerun both install upgrades with `--confirm-scopes` (required here for `search:confluence`).

### Webtrigger

```powershell
forge webtrigger create -e development -f mcpEndpoint -s $site -p Jira --non-interactive
forge webtrigger list -e development -s $site -p Jira
```

Store the resulting URL only in your local `mcp.json` (ignored by Git) or as the optional non-secret `SHIPGUARD_MCP_ENDPOINT_URL` variable.

---

## 10. Security Model & Secret Hygiene

### Implemented controls

- **Fail-closed MCP authentication:** Missing, empty, shorter-than-16-character, or non-visible-ASCII configured tokens reject every request. Verification requires strict single-space `Bearer <token>` and compares fixed-length SHA-256 hashes with `crypto.timingSafeEqual`; header lookup is case-insensitive. Query-string and JSON-body tokens are ignored.
- **Request limits:** 100 KB maximum body size measured in UTF-8 bytes; parse errors and invalid JSON-RPC shapes return structured errors.
- **Prototype-pollution and depth defense:** Parsed JSON-RPC payloads recursively strip `__proto__`, `constructor`, and `prototype` keys, with a recursion depth cap of 32 so deeply nested JSON cannot exhaust the stack.
- **Input validation:** Issue keys, project keys, account IDs, and summaries are validated before REST/JQL/ADF use; summaries reject control and bidi characters. JQL/CQL values are escaped and URL-encoded; issue keys are regex-constrained.
- **Untrusted text sanitization:** Jira/Confluence strings strip C0/C1 controls, Unicode bidi overrides, zero-width characters, and line/paragraph separators; neutralize backticks and `${` markers; and truncate to 10,000 characters.
- **URL safety:** Base URLs and Confluence links are limited to plain HTTPS URLs without credentials; the UI renders links only when the URL passes HTTPS validation. All upstream REST calls time out after 10 seconds.
- **Valid ADF only:** Audit comments and subtask descriptions are built from typed ADF nodes; no empty paragraphs or Markdown syntax inside ADF. Reports include the `mock`/`live` data source.
- **Least privilege manifest:** Scopes are limited to `read:jira-work`, `write:jira-work`, `read:jira-user`, `read:confluence-content.all`, `read:confluence-space.summary`, and `search:confluence` (required for Confluence CQL ADR lookup). The unused `read:confluence-props` scope was removed. There is no external fetch permission because the app uses Forge's built-in Jira/Confluence request APIs.
- **Server-side write validation and context binding:** UI resolvers require payload keys to match the Forge issue context when present; `executeMitigation` ignores client-supplied owner values and derives the owner from server-side analysis. Mitigation creation re-validates inputs, resolves subtask issue types dynamically, checks HTTP response success, and is reused by both Rovo and MCP paths.
- **Verified owner sign-off and privacy:** Live mode reads up to 100 recent comments on the target issue only when component owners exist, checks comment author account IDs and ADF/string text for the `\bshipguard\s+sign[-\s]?off\b` marker, and returns only derived sign-off status. Comment bodies are processed in memory and are never logged, stored, or returned. Lookup failure marks `ownerSignOff` `UNAVAILABLE`. Mock mode reads no live comments and uses deterministic fixture sign-offs.
- **Fail-safe gate matrix:** Every result includes `gateChecks` (`blockers`, `adrFreshness`, `incidentHistory`, `ownerSignOff`) with `PASS`, `FAIL`, or `UNAVAILABLE`, plus `warnings[]`. If any check is `UNAVAILABLE`, a would-be `SAFE_TO_SHIP` result is downgraded to `REVIEW_REQUIRED` so incomplete context cannot certify a release.
- **Duplicate-safe mitigation writes:** Before creating a subtask, `createMitigationSubtask` fetches the parent issue's `subtasks` and compares normalized summaries (trimmed, case-insensitive, collapsed whitespace). A matching existing subtask is returned with `alreadyExists: true` and no Jira write; the UI, ADF, and MCP surfaces report the reused key.
- **MCP tool annotations:** `tools/list` declares `readOnlyHint: true` for both read tools and `readOnlyHint: false` for `shipguard_trigger_mitigation`, with `destructiveHint: false`, `idempotentHint: true`, and `openWorldHint: false` on all three tools. `idempotentHint` is backed by the duplicate mitigation guard.
- **Deterministic PR summary:** `prSummaryMarkdown` is generated without timestamps, sorts context warnings, and sanitizes/escapes workspace text and table cells so untrusted Jira/Confluence content cannot break Markdown tables or inject HTML/template markers.
- **Audit logging:** MCP calls, Rovo actions, and UI resolvers emit structured non-PII audit metadata (surface, static action/tool name, outcome, status code, error category). Token, header, issue key, account ID, email, comment text, and ticket text values are never logged.
- **Data source labeling:** `GateAnalysisResult.source` is included in UI, ADF reports, and MCP responses so mock demo data (`MOCK DEMO`) is never confused with live tenant state (`LIVE WORKSPACE`).
- **Secret redaction:** `getMcpConfigSnippet` returns only a token placeholder, never `process.env.SHIPGUARD_MCP_BEARER_TOKEN`.
- **Git hygiene:** `.gitignore` covers `mcp.json`, `.env*`, key/certificate files, `node_modules/`, `dist/`, `.forge/`, logs, and OS junk. `mcp.json`, `node_modules/`, and `dist/` are untracked from the Git index; local files remain on disk. The bearer token was rotated and verified after historical token material was found in public commits: the historical token returns HTTP `401`, the current rotated bearer works (HTTP `200`), and the current token appears in `0` of 28 historical commits. The repository remains public and no history rewrite was performed; the revoked token string and historical author-email metadata remain in Git history (owner decision whether to rewrite). See `SECURITY.md`.

### Operational rules

- Never commit real tokens, API tokens, emails, or local secret files.
- Do not paste secrets into documentation, screenshots, or demo videos.
- Rotate the bearer token through Forge variables if it is ever exposed, then deploy and refresh local `mcp.json`.
- Keep `SHIPGUARD_USE_MOCK_GRAPH=true` for the deterministic demo unless live data has been seeded and verified. `production` currently uses the same rotated bearer token as `development`; if the token is rotated again, update the encrypted variable in both environments and redeploy both.

---

## 11. Usage, Demo Data & Verification

### Seeder (`scripts/seed-demo.mjs`)

The seeder is idempotent and uses standard Jira/Confluence REST APIs with Basic auth from environment variables supplied only to the local process. `ATLASSIAN_SITE` must be an HTTPS URL. Example (reference only; do not run against the populated `PROJ` project):

**Status 2026-12-22:** live seeding already completed on the demo site (`PROJ-99`..`PROJ-108`, ADR-014, components, owners, and sign-off comments). **Do not rerun against the now-populated `PROJ` project** — the seeder expects a fresh `PROJ` for key alignment. The commands below are reference only; environment credentials were removed after seeding and `SHIPGUARD_USE_MOCK_GRAPH=true` remains active.

```powershell
$env:ATLASSIAN_SITE = "https://<YOUR_SITE>"
$env:ATLASSIAN_EMAIL = "<YOUR_EMAIL>"
$env:ATLASSIAN_API_TOKEN = "<YOUR_API_TOKEN>"
node scripts/seed-demo.mjs
```

It creates or reuses (idempotent, with lookup failures other than HTTP 404 aborting instead of creating duplicates):

- Confluence space `ARCH` and page `ADR-014: Checkout Service Tokenization` (the page body includes `PROJ-101`, `PROJ-100`, and `PROJ-108` so live CQL finds it).
- Jira project `PROJ` (software Kanban template) and components `checkout-core`, `merchant-ui`, `catalog-service`, and `auth-service`, each led by the authenticated seeder account.
- Key alignment for the deterministic mock fixtures (`PROJ-99` through `PROJ-108`): because Jira assigns sequential keys from `PROJ-1` on a fresh project, the seeder creates temporary issues labeled `shipguard-seed-spacer` up to the needed number, creates the fixtures in exact key order, verifies each returned key, and then best-effort deletes the spacers using the Jira bulk delete API with single-issue DELETE fallback. Any leftover spacers are reported with the label so they can be removed; the project must be fresh (or already match the expected fixture keys).
- `PROJ-99`: P1 Checkout Latency & Timeout Incident (labels `shipguard-incident`, `severity-p1`, `component-checkout-core`).
- `PROJ-100`: Migrate Auth Token Signing Key (blocker, transitioned to In Progress when workflow allows).
- `PROJ-101`: Ship Checkout Service v2.4 to Production (linked as blocked by `PROJ-100`).
- `PROJ-102`: Update Merchant Dashboard for v2.4 Release (no sign-off comment, so it stays review-tier).
- `PROJ-103`: Ship Catalog Service v1.8 to Production.
- `PROJ-104`: Complete Legacy Payment Gateway Decommission (Done blocker; filtered from active blockers).
- `PROJ-105`: P2 Merchant Dashboard Rendering Regression (labels `shipguard-incident`, `severity-p2`, `component-merchant-ui`).
- `PROJ-106`: P3 Checkout Logging Format Cleanup (below gate threshold).
- `PROJ-107`: Link Release Notes for Checkout v2.4 (Done).
- `PROJ-108`: Review Auth Service Token Contract (In Progress).
- Owner sign-off comments from the authenticated seeder account on `PROJ-101`, `PROJ-103`, and `PROJ-108` containing `ShipGuard sign-off`; the seeder checks existing target-issue comments first and does not post a duplicate sign-off comment.

Run with `--switch-live` to print the commands for switching from mock to live; the script does not change Forge variables itself.

### Mock demo path

With `SHIPGUARD_USE_MOCK_GRAPH=true`, open `PROJ-101` in Jira, click the **9-dot grid icon** at the top-right of the issue header (`View app actions`), and choose **ShipGuard Release Gate**. Jira hides app issue panels by default; the panel renders in the center column above **Activity**. Wait 5–15 seconds for the analysis to finish:

- Score: `20 / 100`
- Tier: `BLOCKED`
- Source: `MOCK DEMO`
- Signals: `ACTIVE_BLOCKER` (`PROJ-100`, `-35`), `STALE_ADR` (`ADR-014`, 47 drift days, `-20`), `RECENT_COMPONENT_INCIDENT` (`PROJ-99`, P1, `-25`)
- Gate matrix: `blockers FAIL`, `adrFreshness FAIL`, `incidentHistory FAIL`, `ownerSignOff PASS` (Sarah Chen signed off)
- Context warnings: `MOCK DEMO: deterministic fixture data; no live Jira or Confluence records were read.`
- PR summary: deterministic sanitized Markdown with verdict, matrix, signals, warnings, and mitigations
- Component owner: Sarah Chen (`checkout-core`, signed off)
- Connected Context: 21 linked mock entities (10 Jira issues, 8 Confluence pages, 3 owners); the Done blocker `PROJ-104` is present in evidence but filtered from the active blocker list
- All-tier fixtures: `PROJ-102` = `55 / REVIEW_REQUIRED` (`PROJ-105` P2 `merchant-ui` + missing owner sign-off); `PROJ-103` = `100 / SAFE_TO_SHIP` (all four checks `PASS`, Aisha Rahman signed off)
- UI design/wireframe: `docs/ux-wireframe-flow.md`
- Entity inventory & relations: `docs/mock-workspace-entities.md`

### Live mode notes

When `SHIPGUARD_USE_MOCK_GRAPH=false`:

- Blockers come from Jira issue links whose type name contains `block`.
- ADR pages come from Confluence CQL search; a page is stale only when it is an ADR and was last modified more than 30 days before the ticket was created. Confluence lookup failure marks `adrFreshness` `UNAVAILABLE` and adds a warning.
- Incidents come from Jira issues labeled `shipguard-incident` with `severity-pN` and `component-<name>` labels within 90 days. Incident lookup failure marks `incidentHistory` `UNAVAILABLE` and adds a warning.
- Owners come from Jira project component leads for the target issue's components. Live sign-off is verified from owner-authored target-issue comments containing the `ShipGuard sign-off` marker; comment or owner lookup failure marks `ownerSignOff` `UNAVAILABLE` and adds a warning. Incomplete context cannot produce `SAFE_TO_SHIP` (fail-safe downgrade to `REVIEW_REQUIRED`).
- The seeder creates one ADR page with current timestamps, so live drift is not stale until page history reflects older modifications; use mock mode for the scripted demo.
- Do not read owner comment bodies into logs or responses; `PRIVACY.md` documents the in-memory-only processing.

### Verification snapshot (this workspace, updated 2026-12-22)

| Gate | Result |
|------|--------|
| `npx tsc --noEmit` | exit `0` |
| `npm run build` | exit `0` |
| `node --check scripts/seed-demo.mjs` | exit `0` |
| `node --check scripts/verify-mock-workspace.mjs` | exit `0` |
| `node --check scripts/verify-edge-cases.mjs` | exit `0` |
| `npm audit --audit-level=low` | exit `0`; `found 0 vulnerabilities` (`info: 0, low: 0, moderate: 0, high: 0, critical: 0`) |
| Offline mock workspace verification (`SHIPGUARD_USE_MOCK_GRAPH=true node scripts/verify-mock-workspace.mjs`) | exit `0`; `Mock workspace OK: 21 entities; PROJ-101 20/BLOCKED; PROJ-102 55/REVIEW_REQUIRED; PROJ-103 100/SAFE_TO_SHIP` |
| Offline edge-case suite (`SHIPGUARD_USE_MOCK_GRAPH=true SHIPGUARD_MCP_BEARER_TOKEN=<test-only-token> node scripts/verify-edge-cases.mjs`) | exit `0`; `Edge-case checks passed: 23` covering MCP auth/protocol errors, notification `202`, annotated strict schemas, enriched check output (`gateChecks`/`warnings`/`prSummaryMarkdown`), prototype pollution, oversized UTF-8 body, resolver context mismatch, token placeholder redaction, 21-entity all-tier fixtures, `UNAVAILABLE` fail-safe downgrade, PR-summary sanitization, score clamping at 0, duplicate mitigation guard (`alreadyExists` without a second Jira write), validators, and text/object sanitization |
| Offline manifest validation with `@forge/manifest` `validate(false, 'manifest.yml')` | `success: true`, `errors: []`; `bom=false`, `nonAscii=0` |
| `forge lint`, `forge deploy`, `forge install`, `forge webtrigger`, live MCP HTTP smoke | 2026-12-21/22: `forge lint` exit `0` (`No issues found.`); app **v4.5.0** deployed to `development` (major version 4, `Success`; latest deploy `2026-12-21T13:35:42.788Z`); Jira + Confluence `Up-to-date` (`majorVersion 4 (Latest)`, `appVersion 4`); `mcpEndpoint` exists and `SHIPGUARD_MCP_ENDPOINT_URL` is set; unauthenticated MCP returns `401`; authenticated smoke with the current 64-character local bearer passed `initialize 200` (`2024-11-05`), notification `202`, `tools/list 200` (3 annotated tools), `PROJ-101` `20/BLOCKED/mock`, `PROJ-102` `55/REVIEW_REQUIRED/mock`, `PROJ-103` `100/SAFE_TO_SHIP/mock`, blocking graph (`PROJ-100` upstream, stale ADR `123456789` drift 47 days), invalid `issueKey` `-32602`, and no token/stack leaks. |
| `production` deploy, install, webtrigger, live MCP HTTP smoke | 2026-12-21/22: app **v2.1.0** deployed (`2.0.0` at `2026-12-21T18:28:50.907Z`, redeploy with endpoint URL at `2026-12-21T18:33:01.926Z`; major version 2, `Success`); `forge install list -e production --json` shows Jira + Confluence `Up-to-date` (`majorVersion 2 (Latest)`, `appVersion 2`); production variables set (Jira/Confluence base URLs, `SHIPGUARD_USE_MOCK_GRAPH=true`, encrypted bearer aligned with the rotated token, `SHIPGUARD_MCP_ENDPOINT_URL`); production `mcpEndpoint` webtrigger `https://6f96ab0a-d257-4064-af0e-a424630129c9.hello.atlassian-dev.net/x1/ASiHaPLzhR5mqTSlZxPtDfzfyIo` exists; smoke passed: unauthenticated `401`, `initialize 200` (`2024-11-05`), notification `202`, `tools/list 200` (3 annotated tools), `PROJ-101` `20/BLOCKED/mock`, `PROJ-102` `55/REVIEW_REQUIRED/mock`, `PROJ-103` `100/SAFE_TO_SHIP/mock`, blocking graph `200`, invalid `issueKey` `-32602`, token absent from responses. |
| Token rotation and Git history | Rotated bearer verified: historical 32-character token from public commit `9731725` returns HTTP `401`; current 64-character local bearer returns HTTP `200`; current token appears in `0` of 28 historical commits. Repository is public; no history rewrite was performed, so the revoked token string and historical author-email metadata remain in history (owner decision). |
| Live seeding (mock mode kept) | Demo data created on the site: project `PROJ` with `PROJ-99`..`PROJ-108` (including `PROJ-101`..`PROJ-103`), Confluence `ARCH` space + ADR-014 page, component owners, and idempotent owner sign-off comments; `SHIPGUARD_USE_MOCK_GRAPH=true` remains active so the fixture score stays deterministic. |
| Jira issue panel live check | Verified live in Jira: `PROJ-101` `20/100 BLOCKED MOCK DEMO` (FAIL/FAIL/FAIL/PASS, 21 connected entities), `PROJ-102` `55/100 REVIEW_REQUIRED` (PASS/PASS/FAIL/FAIL), `PROJ-103` `100/100 SAFE_TO_SHIP` (all PASS, Aisha Rahman signed off). Panel actions on `PROJ-101`: **Show IDE MCP Config** returns the real webtrigger URL with only the placeholder bearer token; **Create Mitigation Subtask** created `PROJ-109` then reused `PROJ-109` on repeat click; **Post Audit Report to Jira** posted ADF comment `84903` (includes `20 / 100`, `BLOCKED`, `MOCK DEMO`, gate checks, warnings, risk signals); **Re-Evaluate Gate** refreshed the timestamp with the same score. |
| Rovo Agent live check | **ShipGuard Release Gatekeeper** visible in Rovo Chat. Prompt `Is issue PROJ-101 safe to ship?` first showed a **Post Gate Report to Jira** confirmation card (cancelled), then answered `BLOCKED`, `20/100`, `PROJ-100`, `ADR-014` (47 days), `PROJ-99` (P1 `checkout-core`), owner sign-off PASS for Sarah Chen, deductions `-35/-20/-25`, and mitigations. Prompt `What blockers exist for PROJ-101?` returned the same blocker/ADR/incident summary and tier. Prompt `Create a mitigation subtask for PROJ-101.` created `PROJ-110` (Sub-task, parent `PROJ-101`) with a synthesized summary; repeating the same prompt and confirming reused `PROJ-110` with no new subtask. Rovo replies did not restate the `MOCK DEMO` label or Confluence page/account IDs in prose, and the optional prompt-injection attempt was blocked by Rovo's Acceptable Use Policy guardrail before reaching the app. |
| `ATLASSIAN_EMAIL` / `ATLASSIAN_API_TOKEN` | Not stored and not present in the environment; env vars were removed after the owner's private live seeding run. `SHIPGUARD_USE_MOCK_GRAPH=true` stays active for the scripted demo. |

---

## 12. Judging Alignment, Troubleshooting & Limitations

### Codegeist 2026 alignment

- **Technological implementation:** strict TypeScript, Forge `nodejs22.x`, validated manifest `action` modules, Rovo Agent, JSON-RPC 2.0 MCP, deterministic scoring, fail-closed auth, input hardening.
- **Design:** native Jira issue panel with tier and source lozenges, verdict message, context warnings, four-check gate matrix, deterministic PR summary, cited evidence, mitigations, actions, and MCP config viewer.
- **Potential impact:** catches blockers, stale ADRs, repeated component incidents, and missing/unverified owner sign-off before release.
- **Innovation:** the same deterministic gate spans Jira UI, Rovo Chat, and local IDE MCP clients without LLM-credit dependence; fail-safe `UNAVAILABLE` handling and duplicate-safe mitigation writes prevent false confidence and duplicate tickets.
- **Presentation:** `DEMO_AND_SUBMISSION_KIT.md` contains the 4m30s storyboard, Devpost copy, judge instructions, and final checklist. `docs/installation-and-judge-guide.md` is the install/trial guide pre-filled with the demo site, app ID, webtrigger URL, and current live-verification status (no secret values). `docs/PANDUAN_AKSI_1-3_BAHASA_BAYI.md` is the simple Indonesian step-by-step verification guide.

### Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| MCP `401` with a previously working `mcp.json` | Forge bearer variable was rotated or differs from the local copy | Update local `mcp.json` with the current token from Forge variables privately; never paste it into docs |
| Mitigation button reports `Existing mitigation subtask reused` | Duplicate guard found an existing subtask with the same normalized summary | Expected idempotent behavior; no new subtask was created |
| Panel shows `UNAVAILABLE` check and a context warning | Confluence, incident, owner, or sign-off-comment lookup failed in live mode | Check the app install and scopes on both products; `SAFE_TO_SHIP` is deliberately downgraded to `REVIEW_REQUIRED` until context is readable |
| MCP `401` after fresh setup | Token missing, shorter than 16 chars, or app not redeployed | Set encrypted variable, then `forge deploy -e development --non-interactive` |
| Confluence context empty | App not installed on Confluence or CQL has no match | Upgrade install on Confluence; check page contains the issue key |
| Panel shows no analysis | Panel was not opened from the Apps menu, or app install is stale after manifest change | Click the 9-dot `View app actions` icon at the top-right of the issue header → **ShipGuard Release Gate** (panel opens above Activity); if it still fails, run both `forge install --upgrade` commands |
| Rovo shows a `Please review` card before answering | Rovo asks permission to run a write action (`Post Gate Report to Jira` or `Create Mitigation Subtask`) | Click **Cancel** to skip writing (for example to avoid a duplicate audit comment on `PROJ-101`); only confirm Create Mitigation if the summary is correct |
| Rovo answer does not repeat `MOCK DEMO` | Model prose omits the source label/page IDs | Expected model behavior; source label is always in the Jira panel, MCP output, and audit comment |
| Rovo refuses an instruction-like prompt with an Acceptable Use Policy message | Rovo platform guardrail | Not a ShipGuard error; optional prompt-injection test is N/A |
| `forge deploy` manifest error | Wrong module key/schema | Use top-level `action:` modules and `actions:` list in `rovo:agent`; run `forge lint` |
| `npm audit` reports a `prosemirror-view` advisory | Transitive `@forge/react`/`@forge/bridge` chain pins `prosemirror-view < 1.42.3` | Keep `overrides.prosemirror-view` at `1.44.4`; do not downgrade `@forge/react` or `@forge/bridge` |
| `forge lint` / `forge deploy` reports `NOT_LOGGED_IN` | No Forge CLI session and no `FORGE_EMAIL` / `FORGE_API_TOKEN` | Run `forge login`, then rerun the section 9 commands |
| Seeder `API error 401` | Scoped/wrong-account token, unaccepted Confluence invite, or stray whitespace | Accept the Confluence invite, use a Classic (unscoped) API token for the site account, trim env values, rerun the seeder |
| Seeder reports unexpected Jira key numbering | Existing project `PROJ` is not fresh or has missing/extra issues | Use a fresh `PROJ` project or clean the labeled `shipguard-seed-spacer` issues; the seeder never creates fixtures on a mismatch |

### Dependency hardening and advisories

- Upgraded `@forge/api` from `4.3.0` to `8.6.1`, which removed the 3 moderate advisories (`@forge/egress`, `minimatch`).
- Added `"overrides": { "prosemirror-view": "1.44.4" }` in `package.json`. The 8 high-severity findings all traced to one root advisory, GHSA-c8x8-7fp4-3x9w (ProseMirror paste-handling XSS, fixed in `1.42.3`), pulled in transitively by `@forge/react@12.6.2` and `@forge/bridge@7.5.1` through `@atlaskit/editor-prosemirror`.
- Result: `npm audit` reports `0` vulnerabilities at all severities. `package-lock.json` uses registry-only `https://registry.npmjs.org` tarballs with integrity hashes. One transitive package (`iframe-resizer@4.4.5`, MIT) declares a `postinstall` script (`node bin/post.js`); review it if your collaboration policy requires `--ignore-scripts`. Re-test the Jira panel after future Atlassian package upgrades and remove the override once upstream releases ship a fixed `prosemirror-view`.

### License and collaboration

- ShipGuard is released under the MIT License (see `LICENSE`); `package.json` declares `"license": "MIT"` and stays `private` so it is never published to npm by accident.
- Add submission collaborators in the Atlassian Developer Console and in the Git hosting repository as required by Codegeist rules.
- Do not commit `.env`, `mcp.json`, or real tokens while collaborating.
