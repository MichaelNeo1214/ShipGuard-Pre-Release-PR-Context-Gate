# ShipGuard — Pre-Release & PR Context Gate

ShipGuard is an Atlassian Forge app that gates Jira issue releases and pull requests on cross-product context. It aggregates blocking Jira work, Confluence Architecture Decision Record (ADR) drift, recent component incidents, and component ownership, then computes a deterministic **Ship Confidence Score (0–100)** and risk tier (`SAFE_TO_SHIP`, `REVIEW_REQUIRED`, `BLOCKED`).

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
| App ID | `<YOUR_APP_ID>` (preserved in `manifest.yml`; omitted from docs) |
| Site | `https://<YOUR_ATLASSIAN_SITE>` |
| Submission deadline | December 22, 2026 @ 12:00 PM PT |
| Winners announced | February 15, 2027 |
| Default demo mode | `SHIPGUARD_USE_MOCK_GRAPH=true` in `development` |
| Demo issue | `PROJ-101` (mock score `20 / 100`, tier `BLOCKED`) |

**Repository hygiene:** `mcp.json`, `.env*`, key/secret files, `node_modules/`, and `dist/` are ignored, and `mcp.json` is untracked from the Git index. Only source, config, docs, lockfile, and scripts belong in version control. See `SECURITY.md`, `PRIVACY.md`, and `AUDIT_SECURITY_PRIVACY_REPORT.md` for the security, privacy, and audit posture.

---

## 2. Problem Statement & Solution

Release approvals often look green in Jira while critical context is missing:

- An unresolved upstream Jira blocker is still open.
- A linked Confluence ADR has not been updated for more than 30 days before the release ticket was created.
- A P1/P2 incident recently affected the same component.
- No component owner is assigned to sign off.

ShipGuard turns those signals into one deterministic gate result with explicit evidence citations and actionable mitigations. Every signal and mitigation cites a Jira issue key, Confluence page ID, incident key, or owner account ID.

### What is implemented

- Cross-product context aggregation with a deterministic mock provider for demos and a live Jira/Confluence REST provider.
- A deterministic weighted risk scorer with clamped 0–100 scoring and three explicit tiers.
- A Forge UI Kit Jira issue panel with evidence, mitigations, actions, and an MCP config viewer.
- A Rovo Agent and three declared `action` modules in `manifest.yml`.
- A hardened MCP server with fail-closed bearer authentication, validation, payload limits, and JSON-RPC 2.0 notification support.

### Scope boundaries

- Live mode uses standard Jira REST and Confluence REST APIs through `@forge/api`. It does **not** call an invented Teamwork Graph REST endpoint.
- The manifest does not declare Teamwork Graph GraphQL/Cypher scopes. Forge's documented `requestGraph` is a possible future replacement for the live provider after the tenant's Graph scopes are verified.
- Mock mode is the default for the seeded demo so the `PROJ-101` narrative is deterministic regardless of live workspace timing.

---

## 3. Feature Inventory

### Context provider (`src/services/teamworkGraph.ts`)

| Capability | Mock mode (`SHIPGUARD_USE_MOCK_GRAPH=true`) | Live mode (`false`) |
|------------|----------------------------------------------|---------------------|
| Target issue | Deterministic `PROJ-101`-style release candidate | `GET /rest/api/3/issue/{issueKey}` |
| Blockers | `PROJ-100` upstream, In Progress | Jira `issuelinks` with `Blocks` link type; mirrors upstream/downstream status |
| ADR pages | `ADR-014` stale by 47 days; runbook current | Confluence CQL `text ~ "ISSUE-KEY"` search; issue key matched in title or body |
| Context drift | ADR last modified >30 days before ticket creation | `ticketCreated - pageLastModified` in days; stale only when page is an ADR and drift >30 days |
| Incidents | `PROJ-99` P1 on `checkout-core` (plus `PROJ-105`/`PROJ-106` fixtures) | Jira JQL `labels = "shipguard-incident"` within 90 days; severity/component parsed from labels |
| Owners | Sarah Chen for `checkout-core` (plus Daniel Park/Aisha Rahman fixtures) | Jira component leads for components on the target issue |
| Linked entities | 20 mock Jira/Confluence/owner nodes exposed to the panel | Live mode derives entities from Jira/Confluence REST; no flat graph list is emitted |

All Jira/Confluence text fields — including status names, component names, incident text, and owner display names — pass through `sanitizeUntrustedText()` before leaving the provider. It strips C0/C1 controls, Unicode bidi overrides and zero-width characters, neutralizes template markers, and truncates to 10,000 characters. Upstream REST calls use a 10-second timeout. Confluence, incident, and owner lookup failures degrade gracefully with a `console.warn` diagnostic (HTTP status only, no secrets) instead of blocking the Jira gate.

### Risk engine (`src/services/riskScorer.ts`)

- Base score `100`.
- Per-signal deductions and clamped 0–100 total.
- Deterministic tier selection.
- Mitigation generation with citations and owner account IDs.
- Server-side recomputation in the UI resolver and MCP tool paths; client-supplied score/analysis and owner payloads are never trusted.
- An explicit `source` field (`mock` or `live`) is included in every `GateAnalysisResult` and shown in the UI, ADF report, and MCP responses.

### Jira issue panel (`src/frontend/index.tsx`, `src/resolvers/uiBridge.ts`)

- Detects the current issue key from Forge issue context.
- Shows tier lozenge, score, data source (`Mock demo data` or `Live Jira/Confluence data`), evaluation time, risk signals, active blockers, stale ADRs, incidents, owners, and mitigations.
- Validates links before rendering them; only plain HTTPS URLs become clickable.
- Actions: **Create Mitigation Subtask**, **Post Audit Report to Jira**, **Re-Evaluate Gate**, **Show/Hide IDE MCP Config**.
- Resolver contract (every resolver is bound to the Forge issue context when present):

| Resolver | Payload | Behavior |
|----------|---------|----------|
| `getGateAnalysis` | `{ issueKey? }` | Requires a matching issue context when present; scores risk and returns `GateAnalysisResult` |
| `executeMitigation` | `{ parentIssueKey?, ownerAccountId? }` | Requires a matching context; ignores client-supplied owner, recomputes server-side, derives owner from analysis, delegates to `createMitigationSubtask` |
| `postReportToJira` | `{ issueKey? }` | Requires a matching context; validates input and posts a valid ADF audit comment with data source |
| `getMcpConfigSnippet` | — | Returns HTTP `url` + `headers.Authorization` snippet with a token placeholder; non-HTTPS endpoint values fall back to the placeholder |

### Rovo Agent and actions (`manifest.yml`, `src/rovo/actions.ts`)

| Action key | Verb | Function | Inputs |
|------------|------|----------|--------|
| `shipguard-analyze-release-readiness` | `GET` | `analyzeReleaseReadiness` | `issueKey` (required) |
| `shipguard-post-gate-report-to-jira` | `CREATE` | `postGateReportToJira` | `issueKey` (required) |
| `shipguard-create-mitigation-subtask` | `CREATE` | `createMitigationSubtask` | `parentIssueKey` (required), `summary` (required), `ownerAccountId` (optional) |

The `rovo:agent` module references all three action keys in `actions:` and includes a prompt-injection defense rule that treats Jira/Confluence text as untrusted data. ADF output uses real heading, paragraph, bullet-list, and list-item nodes — no empty paragraphs or Markdown literals.

### MCP server (`src/mcp/server.ts`)

| Method | Behavior |
|--------|----------|
| `initialize` | Returns `protocolVersion: 2024-11-05`, tools capability, server info |
| `notifications/initialized` | JSON-RPC notification without `id` accepted with HTTP `202` and empty body |
| Any notification without `id` | Acknowledged with HTTP `202` and no JSON-RPC response |
| `tools/list` | Returns the three ShipGuard tools with strict JSON Schemas (`additionalProperties: false`, `pattern`, `minLength`, `maxLength`) |
| `tools/call` | Dispatches to `shipguard_check_pr_context`, `shipguard_get_blocking_graph`, or `shipguard_trigger_mitigation`; runtime argument allowlist rejects unknown keys |

| MCP tool | Arguments | Result |
|----------|-----------|--------|
| `shipguard_check_pr_context` | `issueKey` | Score, tier, `safeToShip`, source, signals, mitigations |
| `shipguard_get_blocking_graph` | `issueKey` | Active blockers and stale ADRs |
| `shipguard_trigger_mitigation` | `parentIssueKey`, `summary`, `ownerAccountId?` | Creates subtask through `createMitigationSubtask`; returns key, score, tier |

`shipguard_trigger_mitigation` delegates write logic to the existing validated action instead of duplicating Jira issue creation.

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
2. Fetch or construct `TeamworkGraphContext`.
3. Compute signals and mitigations in `scoreRisk()`.
4. Return the same `GateAnalysisResult` shape to the panel, Rovo action, or MCP client.
5. For write actions, re-validate all inputs and check HTTP response status before reporting success.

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
| Lint/CLI | Forge CLI | `forge lint`, `forge deploy`, `forge install`, `forge variables` passed locally |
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
| `MISSING_OWNER_SIGN_OFF` | `-20` | No component owner found for the release issue | Target issue key and components |

- Base score: `100`.
- Total: `clamp(100 + sum(deductions), 0, 100)`.
- Tiers:
  - `SAFE_TO_SHIP`: score `>= 80`
  - `REVIEW_REQUIRED`: score `50–79`
  - `BLOCKED`: score `< 50`
- Mock demo `PROJ-101`: `100 - 35 - 20 - 25 = 20` → `BLOCKED` (owner present, so no owner deduction).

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

Expected in mock mode: `initialize` returns protocol `2024-11-05`; `tools/list` returns all three tools; `shipguard_check_pr_context` returns `score: 20`, `tier: "BLOCKED"`, and `source: "mock"`.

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
forge lint
```

Each command must exit with code `0` before deployment. `npm audit` reports `0` vulnerabilities at all severities (low, moderate, high, critical); see section 12 for the `prosemirror-view` override.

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
- **Audit logging:** MCP calls, Rovo actions, and UI resolvers emit structured non-PII audit metadata (surface, static action/tool name, outcome, status code, error category). Token, header, issue key, account ID, and ticket text values are never logged.
- **Data source labeling:** `GateAnalysisResult.source` is included in UI, ADF reports, and MCP responses so mock demo data is never confused with live tenant state.
- **Secret redaction:** `getMcpConfigSnippet` returns only a token placeholder, never `process.env.SHIPGUARD_MCP_BEARER_TOKEN`.
- **Git hygiene:** `.gitignore` covers `mcp.json`, `.env*`, key/certificate files, `node_modules/`, `dist/`, `.forge/`, logs, and OS junk. `mcp.json`, `node_modules/`, and `dist/` are untracked from the Git index; local files remain on disk. If any token was ever committed, rotate it and scrub Git history before making the repository public; see `SECURITY.md`.

### Operational rules

- Never commit real tokens, API tokens, emails, or local secret files.
- Do not paste secrets into documentation, screenshots, or demo videos.
- Rotate the bearer token through Forge variables if it is ever exposed, then deploy and refresh local `mcp.json`.
- Keep `SHIPGUARD_USE_MOCK_GRAPH=true` for the deterministic demo unless live data has been seeded and verified.

---

## 11. Usage, Demo Data & Verification

### Seeder (`scripts/seed-demo.mjs`)

The seeder is idempotent and uses standard Jira/Confluence REST APIs with Basic auth from environment variables supplied only to the local process. `ATLASSIAN_SITE` must be an HTTPS URL:

```powershell
$env:ATLASSIAN_SITE = "https://<YOUR_SITE>"
$env:ATLASSIAN_EMAIL = "<YOUR_EMAIL>"
$env:ATLASSIAN_API_TOKEN = "<YOUR_API_TOKEN>"
node scripts/seed-demo.mjs
```

It creates or reuses:

- Confluence space `ARCH` and page `ADR-014: Checkout Service Tokenization`.
- Jira project `PROJ`, component `checkout-core`, and component lead.
- `PROJ-100`: Migrate Auth Token Signing Key (blocker, transitioned to In Progress when workflow allows).
- `PROJ-99`: P1 Checkout Latency & Timeout Incident (labels `shipguard-incident`, `severity-p1`, `component-checkout-core`).
- `PROJ-101`: Ship Checkout Service v2.4 to Production (linked as blocked by `PROJ-100`).

Run with `--switch-live` to print the commands for switching from mock to live; the script does not change Forge variables itself.

### Mock demo path

With `SHIPGUARD_USE_MOCK_GRAPH=true`, open `PROJ-101` in Jira and open the **ShipGuard Release Gate** panel:

- Score: `20 / 100`
- Tier: `BLOCKED`
- Signals: `ACTIVE_BLOCKER` (`PROJ-100`, `-35`), `STALE_ADR` (`ADR-014`, 47 drift days, `-20`), `RECENT_COMPONENT_INCIDENT` (`PROJ-99`, P1, `-25`)
- Component owner: Sarah Chen (`checkout-core`)
- Connected Context: 20 linked mock entities (9 Jira issues, 8 Confluence pages, 3 owners); the Done blocker `PROJ-104` is present in evidence but filtered from the active blocker list
- UI design/wireframe: `docs/ux-wireframe-flow.md`
- Entity inventory & relations: `docs/mock-workspace-entities.md`

### Live mode notes

When `SHIPGUARD_USE_MOCK_GRAPH=false`:

- Blockers come from Jira issue links whose type name contains `block`.
- ADR pages come from Confluence CQL search; a page is stale only when it is an ADR and was last modified more than 30 days before the ticket was created.
- Incidents come from Jira issues labeled `shipguard-incident` with `severity-pN` and `component-<name>` labels within 90 days.
- Owners come from Jira project component leads for the target issue's components.
- Freshly seeded ADR pages have current timestamps, so live drift is not stale until page history reflects older modifications; use mock mode for the scripted demo.

### Verification snapshot (this workspace)

| Gate | Result |
|------|--------|
| `npx tsc --noEmit` | exit `0` (re-run 2026-12-18) |
| `npm run build` | exit `0` |
| `node --check scripts/seed-demo.mjs` | exit `0` |
| `node --check scripts/verify-mock-workspace.mjs` | exit `0` |
| `node --check scripts/verify-edge-cases.mjs` | exit `0` |
| `npm audit` (all severities) | exit `0`; `0` vulnerabilities (`info: 0, low: 0, moderate: 0, high: 0, critical: 0`) |
| Offline mock workspace verification (`SHIPGUARD_USE_MOCK_GRAPH=true node scripts/verify-mock-workspace.mjs`) | exit `0`; 20 linked entities; `PROJ-101` remains `20/100` `BLOCKED` |
| Offline edge-case suite (`SHIPGUARD_USE_MOCK_GRAPH=true SHIPGUARD_MCP_BEARER_TOKEN=<test-only-token> node scripts/verify-edge-cases.mjs`) | exit `0`; 19 checks covering MCP auth/protocol errors, notification, schema, prototype pollution, oversized body, resolver context mismatch, token redaction, risk clamping, validators, and text sanitization |
| Offline manifest validation with `@forge/manifest` `validate(false, 'manifest.yml')` (same engine as `forge lint`) | `success: true`, `errors: []` |
| Offline handler smoke on `dist/index.js` (44 checks in the latest pass, exit `0`): auth `401` cases (missing/wrong/short configured token/missing configured token/malformed scheme/double space/trailing token/lowercase scheme/query-string token), case-insensitive header success, `initialize` `200`, notifications `202`, `tools/list` 3 strict schemas with `additionalProperties: false`, all 3 MCP tools (`PROJ-101` -> `20 / BLOCKED / mock`; blocking graph `PROJ-100` + ADR page `123456789` drift `47`; mitigation delegation with offline stubbed Jira write and auto owner), invalid args `-32602`, unknown tool/method generic errors without reflection, invalid envelope/parse `400` (`-32600`/`-32700`), multi-byte UTF-8 >100 KB `413`, 500-level nesting + prototype pollution strip, untrusted-text control/bidi/zero-width stripping, resolver context binding + mismatch rejection + client owner ignored, MCP snippet placeholder without token, risk score `100/80/55/50/45/20/0` and tier mapping, NaN-date context, seeder loopback/HTTP/credential URL rejection, audit-log JSON without token or issue key | all pass, exit `0` |
| `forge lint`, `forge deploy`, `forge install`, `forge webtrigger`, live MCP HTTP smoke | Not run in the latest pass: the local Forge CLI has no stored login and `FORGE_EMAIL` / `FORGE_API_TOKEN` are not set. Run `forge login` (or export the two variables), then run the commands in section 9 and the smoke test in section 8. |
| `ATLASSIAN_EMAIL` / `ATLASSIAN_API_TOKEN` | Not set in this environment. `SHIPGUARD_USE_MOCK_GRAPH=true` stays active for the scripted demo. |

---

## 12. Judging Alignment, Troubleshooting & Limitations

### Codegeist 2026 alignment

- **Technological implementation:** strict TypeScript, Forge `nodejs22.x`, validated manifest `action` modules, Rovo Agent, JSON-RPC 2.0 MCP, deterministic scoring, fail-closed auth, input hardening.
- **Design:** native Jira issue panel with clear tier lozenge, cited evidence, mitigations, actions, and MCP config viewer.
- **Potential impact:** catches blockers, stale ADRs, repeated component incidents, and missing ownership before release.
- **Innovation:** the same deterministic gate spans Jira UI, Rovo Chat, and local IDE MCP clients without LLM-credit dependence.
- **Presentation:** `DEMO_AND_SUBMISSION_KIT.md` contains the 4m30s storyboard, Devpost copy, judge instructions, and final checklist. `docs/installation-and-judge-guide.md` is the fill-in-ready install/trial guide with placeholders for the demo site, app ID, and MCP webtrigger URL.

### Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| MCP `401` with a previously working `mcp.json` | Forge bearer variable was rotated or differs from the local copy | Update local `mcp.json` with the current token from Forge variables; never paste it into docs |
| MCP `401` after fresh setup | Token missing, shorter than 16 chars, or app not redeployed | Set encrypted variable, then `forge deploy -e development --non-interactive` |
| Confluence context empty | App not installed on Confluence or CQL has no match | Upgrade install on Confluence; check page contains the issue key |
| Panel shows no analysis | App install is stale after manifest change | Run both `forge install --upgrade` commands |
| `forge deploy` manifest error | Wrong module key/schema | Use top-level `action:` modules and `actions:` list in `rovo:agent`; run `forge lint` |
| `npm audit` reports a `prosemirror-view` advisory | Transitive `@forge/react`/`@forge/bridge` chain pins `prosemirror-view < 1.42.3` | Keep `overrides.prosemirror-view` at `1.44.4`; do not downgrade `@forge/react` or `@forge/bridge` |
| `forge lint` / `forge deploy` reports `NOT_LOGGED_IN` | No Forge CLI session and no `FORGE_EMAIL` / `FORGE_API_TOKEN` | Run `forge login`, then rerun the section 9 commands |

### Dependency hardening and advisories

- Upgraded `@forge/api` from `4.3.0` to `8.6.1`, which removed the 3 moderate advisories (`@forge/egress`, `minimatch`).
- Added `"overrides": { "prosemirror-view": "1.44.4" }` in `package.json`. The 8 high-severity findings all traced to one root advisory, GHSA-c8x8-7fp4-3x9w (ProseMirror paste-handling XSS, fixed in `1.42.3`), pulled in transitively by `@forge/react@12.6.2` and `@forge/bridge@7.5.1` through `@atlaskit/editor-prosemirror`.
- Result: `npm audit` reports `0` vulnerabilities at all severities. `package-lock.json` uses registry-only `https://registry.npmjs.org` tarballs with integrity hashes. One transitive package (`iframe-resizer@4.4.5`, MIT) declares a `postinstall` script (`node bin/post.js`); review it if your collaboration policy requires `--ignore-scripts`. Re-test the Jira panel after future Atlassian package upgrades and remove the override once upstream releases ship a fixed `prosemirror-view`.

### License and collaboration

- `package.json` is marked `private` and has no `license` field; no `LICENSE` file is present yet. Choose a license and add `LICENSE` (and a matching `license` field) before making the repository public for submission, using your own team name as the copyright holder.
- Add submission collaborators in the Atlassian Developer Console and in the Git hosting repository as required by Codegeist rules.
- Do not commit `.env`, `mcp.json`, or real tokens while collaborating.
