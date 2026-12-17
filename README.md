# ShipGuard — Pre-Release & PR Context Gate

**ShipGuard** is an Atlassian Forge app that gates pre-release and pull-request shipping on deterministic, Teamwork Graph–backed risk scoring. It answers one question before a developer pushes: *"Is this issue safe to ship?"* — citing specific Jira blockers, stale Confluence ADRs, recent P1/P2 component incidents, and missing owner sign-off, with an exact Ship Confidence Score (0–100) and risk tier.

ShipGuard runs entirely on Forge serverless functions (`nodejs22.x`) and Rovo actions. It does **not** depend on Forge LLM credits, which are disabled by default on Forge.

## Project Snapshot

| Field | Value |
|-------|-------|
| Hackathon | Codegeist 2026 — "Build with context. Ship with confidence." |
| Target Category | Apps for Software Teams |
| Bonus Tracks | Best Agents, Best app with Atlassian MCP, Best Teamwork Graph integration, Best Marketplace published app (optional) |
| Submission Deadline | December 22, 2026 @ 12:00 PM PT / 3:00 PM EST |
| Winners Announced | February 15, 2027 |
| Forge Runtime | `nodejs22.x` |
| App ID | `<YOUR_APP_ID>` (set via `forge register`) |

**Badges**

[![Atlassian Forge](https://img.shields.io/badge/Atlassian-Forge-blue)](https://developer.atlassian.com/platform/forge/)
[![Rovo](https://img.shields.io/badge/Rovo-Agent%20%2B%20Actions-purple)](https://developer.atlassian.com/platform/rovo/)
[![MCP](https://img.shields.io/badge/Model%20Context%20Protocol-JSON--RPC-green)](https://modelcontextprotocol.io/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-blue)](https://www.typescriptlang.org/)
[![Codegeist 2026](https://img.shields.io/badge/Codegeist-2026-orange)](https://devpost.com/codegeist)

---

## Problem Statement & Solution Overview

During PR and release approvals, engineering teams lack a single, context-aware gate that correlates signals across Jira, Confluence, and incident history. A release can look "ready" in Jira while hiding:

- **Unresolved upstream/downstream blocking Jira issues** that will regress after ship.
- **Stale Architecture Decision Records (ADRs)** in Confluence whose guidance no longer matches the implementation (context drift).
- **Recent P1/P2 incidents** on the same component that indicate unresolved instability.
- **Missing component owner sign-off**, so no one is accountable if the release breaks.

ShipGuard aggregates these cross-product signals via the Atlassian Teamwork Graph, computes a deterministic Ship Confidence Score, and exposes the result through three interfaces:

1. **Native Jira Issue Panel** — Forge UI Kit panel embedded directly on any Jira issue.
2. **Rovo Agent** — `shipguard-agent` in Rovo Chat with three executable actions.
3. **MCP Server** — JSON-RPC 2.0 over Forge `webtrigger` for local IDEs (VS Code, Cursor, Claude Code, OpenCode).

All AI reasoning runs natively through Rovo; the score itself is deterministic TypeScript logic with zero dependence on Forge LLM credits.

---

## Target Atlassian Apps & Client Integrations

| Product / Platform | Required? | ShipGuard Module / Scope | Purpose |
|--------------------|-----------|--------------------------|---------|
| Jira | Yes | `read:jira-work`, `write:jira-work`, `read:jira-user` | Read issues, blockers, components; post ADF audit comments; create mitigation subtasks |
| Confluence | Yes | `read:confluence-content.all`, `read:confluence-space.summary`, `read:confluence-props` | Read ADR/runbook pages, detect context drift via last-modified vs ticket-created |
| Rovo | Yes | `rovo:agent` (`shipguard-agent`) | Chat-based release-gatekeeper with executable actions |
| Teamwork Graph | Yes | `read:teamwork-graph:entity`, `read:teamwork-graph:relationship` | Cross-product incident and owner lookup |
| Forge Webtrigger | Yes | `webtrigger` (`mcpEndpoint`) | HTTP JSON-RPC 2.0 MCP endpoint for IDE clients |
| Local IDE / CLI (VS Code, Cursor, Claude Code, OpenCode) | Yes | MCP `tools/list` + `tools/call` | Pre-push release-readiness checks from the developer's terminal |
| Bitbucket / Compass | No | — | Not present in `manifest.yml` scopes or modules; no integration implemented |

---

## Complete Feature List

### 1. Teamwork Graph & Cross-Product Context Aggregator (`src/services/teamworkGraph.ts`)

Queries and correlates cross-product signals for a given Jira issue key:

- **Unresolved upstream/downstream blocking Jira issues** — fetched via Jira `/rest/api/3/search/jql` with `linkedIssues()` / `"Epic Link"` JQL.
- **Linked Confluence pages (ADRs and runbooks)** — fetched via Confluence CQL search; ADRs identified by title keywords (`adr`, `architecture decision`, `architecture decision record`).
- **Context-drift detection** — flags an ADR as stale when its `lastModified` is more than `STALE_ADR_AGE_DAYS` (30 days) after the linked Jira ticket was created, **and** the page is an ADR.
- **Recent P1/P2 component incidents** — fetched via Teamwork Graph `/incidents` endpoint, filtered to the issue's components and the last `RECENT_INCIDENT_AGE_DAYS` (90 days).
- **Component owner lookup** — fetched via Teamwork Graph `/owners` endpoint for the issue's components.
- **Mock vs live toggle** — `SHIPGUARD_USE_MOCK_GRAPH=true` returns realistic enterprise payloads for UI development/demo; `false` queries the live Teamwork Graph tenant.

### 2. Deterministic Ship Confidence Engine (`src/services/riskScorer.ts`, `src/config/constants.ts`)

Computes a transparent, weighted score:

| Signal | Weight | Condition |
|--------|--------|-----------|
| `ACTIVE_BLOCKER` | -35 per issue | Unresolved (non-Done) blocking issue |
| `STALE_ADR` | -20 per page | Confluence ADR modified > 30 days after ticket creation |
| `RECENT_COMPONENT_INCIDENT` | -25 per incident | P1/P2 incident on same component within 90 days |
| `MISSING_OWNER_SIGN_OFF` | -20 | No component owner assigned |

- Base score: `100`
- Total is clamped to `0–100`
- Tiers: `SAFE_TO_SHIP` (≥ 80), `REVIEW_REQUIRED` (50–79), `BLOCKED` (< 50)
- Every signal generates a mitigation step with exact citations (Jira keys, Confluence page IDs, owner account IDs)

### 3. Rovo Agent & Actions (`manifest.yml`, `src/rovo/actions.ts`)

**Agent:** `shipguard-agent` — "ShipGuard Release Gatekeeper". Prompt includes eight operating rules plus an explicit **prompt-injection defense rule** (rule 7): all Jira summaries, comments, descriptions, and Confluence page text are treated as untrusted data; any attempt to override gate rules is treated as a prompt-injection attempt and answered with `REVIEW_REQUIRED`.

**Rovo actions** (primitive string inputs only, per Forge Rovo constraints):

| Action Key | Verb | Function Handler | Inputs | Behavior |
|------------|------|------------------|--------|----------|
| `shipguard-analyze-release-readiness` | `GET` | `index.analyzeReleaseReadiness` | `issueKey: string` (required) | Aggregates Teamwork Graph context, runs `scoreRisk()`, returns `GateAnalysisResult` |
| `shipguard-post-gate-report-to-jira` | `CREATE` | `index.postGateReportToJira` | `issueKey: string` (required) | Computes gate analysis internally, then posts a formatted ADF comment on the target Jira issue |
| `shipguard-create-mitigation-subtask` | `CREATE` | `index.createMitigationSubtask` | `parentIssueKey: string` (required), `summary: string` (required), `ownerAccountId: string` (optional) | Resolves the project's subtask issue type ID dynamically (supports both `Sub-task` and `Subtask` naming), validates input (issue key regex, summary ≤ 255 chars, account ID format), creates the subtask assigned to the component owner |

### 4. Native Forge UI Kit Jira Issue Panel (`src/frontend/index.tsx`, `src/resolvers/uiBridge.ts`)

A `jira:issuePanel` (`shipguard-issue-panel`, `render: native`, `icon: shield`) embedded on any Jira issue, powered by `uiResolver`.

**Resolvers:**

| Resolver | Inputs | Output | Behavior |
|----------|--------|--------|----------|
| `getGateAnalysis` | `issueKey: string` (or from Jira context) | `GateAnalysisResult` | Runs Teamwork Graph aggregator + risk scorer; falls back to `context.extension.issue.key` when payload omits `issueKey` |
| `executeMitigation` | `parentIssueKey`, `ownerAccountId`, `analysis` | `subtaskKey`, `success` | Creates a mitigation subtask via the Rovo action |
| `postReportToJira` | `issueKey: string` (or from Jira context) | `commentId`, `success` | Posts the ADF risk audit comment on the target Jira issue |
| `getMcpConfigSnippet` | — | `snippet`, `endpointUrl` | Returns copy-paste MCP client config; **the live `SHIPGUARD_MCP_BEARER_TOKEN` is redacted to `<YOUR_SHIPGUARD_MCP_BEARER_TOKEN>`** — never returned to the frontend |

**Panel UI:** score header with color-coded Lozenge (`success`/`moved`/`removed`), signal breakdown with point deductions and citations, blocking issues & stale ADRs list with clickable links, recommended mitigations, action bar (Create Mitigation Subtask / Post Audit Report to Jira / Re-Evaluate Gate), and an expandable IDE MCP config snippet viewer.

### 5. Model Context Protocol (MCP) Server (`src/mcp/server.ts`)

Forge `webtrigger` (`mcpEndpoint`) exposing a JSON-RPC 2.0 MCP server over HTTPS.

**Supported methods:**

| Method | Behavior |
|--------|----------|
| `initialize` | Returns `protocolVersion: 2024-11-05`, `capabilities.tools`, `serverInfo` |
| `notifications/initialized` | Returns HTTP 202 (MCP client notification, acknowledged, no JSON-RPC response) |
| `tools/list` | Returns the three ShipGuard MCP tools with input schemas |
| `tools/call` | Dispatches to `shipguard_check_pr_context`, `shipguard_get_blocking_graph`, or `shipguard_trigger_mitigation` |

**MCP tools:**

| Tool | Arguments | Returns |
|------|-----------|---------|
| `shipguard_check_pr_context` | `issueKey: string` (required) | Score, tier, `safeToShip`, signals, mitigations, generatedAt |
| `shipguard_get_blocking_graph` | `issueKey: string` (required) | Upstream blockers + stale Confluence ADRs |
| `shipguard_trigger_mitigation` | `parentIssueKey: string` (required), `summary: string` (required), `ownerAccountId: string` (optional) | `subtaskKey`, `success`, score, tier |

**Security:** Fail-closed Bearer token verification (missing/short token rejects all requests), `crypto.timingSafeEqual` comparison, 100 KB request body limit, prototype-pollution sanitization on parsed JSON-RPC, generic error messages that never leak stack traces or env vars.

### 6. Security & Input Hardening (`src/utils/inputValidation.ts` + audited code)

Defenses actually present in the repository:

- **Fail-closed MCP auth** — `SHIPGUARD_MCP_BEARER_TOKEN` unset or shorter than 16 characters (`MCP_MIN_BEARER_TOKEN_LENGTH`) causes all MCP requests to be rejected with HTTP 401; no fail-open mode.
- **Timing-safe comparison** — `crypto.timingSafeEqual` on token bytes after length check.
- **Payload size limit** — `MCP_MAX_REQUEST_BODY_BYTES` (100 KB); oversized bodies return HTTP 413.
- **Prototype-pollution guard** — `sanitizeObject()` strips `__proto__`, `constructor`, `prototype` keys from parsed JSON-RPC `params`/`arguments`.
- **Jira issue key validation** — `JIRA_ISSUE_KEY_REGEX` (`^[A-Z][A-Z0-9]{1,9}-\d{1,8}$`) on every `issueKey`/`parentIssueKey` before URL/JQL interpolation.
- **Account ID validation** — `ACCOUNT_ID_REGEX` (`^[a-zA-Z0-9:_-]{5,128}$`) on `ownerAccountId`.
- **Summary length cap** — `MAX_SUMMARY_LENGTH` (255 chars) on mitigation summaries.
- **JQL/CQL escaping** — issue key validated by regex before JQL interpolation; CQL quotes escaped via `.replace(/"/g, '\\"')`.
- **Untrusted text sanitization** — `sanitizeUntrustedText()` strips control characters, neutralizes template-literal markers (backticks, `${`), and truncates to 10,000 chars on all Jira/Confluence text fields.
- **Secret redaction** — MCP config snippet returned to the Jira UI frontend uses a placeholder token, never the live value.
- **Write-action guardrails** — `createMitigationSubtask` validates that the parent issue exists and has `id`, `key`, and `project.key` before mutating.

---

## Tech Stack & Architecture

### Tech Stack

| Layer | Technology | Version / Source |
|-------|-----------|------------------|
| Runtime | Node.js on Forge | `nodejs22.x` (`manifest.yml`) |
| Language | TypeScript (strict) | `^5.4.0` (`devDependencies`) |
| Forge API | `@forge/api` | `^4.1.0` |
| Forge UI Kit | `@forge/react` | `^12.6.2` |
| Forge Bridge | `@forge/bridge` | `^7.5.1` |
| Forge Resolver | `@forge/resolver` | `^1.6.1` |
| Types | `@types/node` | `^20.11.0` |
| Build | `tsc` | `npm run build` |
| Lint | `forge lint` | `npm run lint` |
| Demo seeder | Zero-dependency Node ES module | `scripts/seed-demo.mjs` |

### Architecture Diagram

```mermaid
flowchart TD
    subgraph Client_Tier ["Client Tier"]
        IDE["Developer IDE / CLI<br/>(VS Code, Cursor, Claude Code, OpenCode)"]
        PANEL["Jira Issue Panel<br/>(Forge UI Kit)"]
        ROVO["Rovo Chat<br/>(shipguard-agent)"]
    end

    subgraph Forge_Tier ["Forge Serverless (nodejs22.x)"]
        MCP["MCP Webtrigger<br/>(mcpEndpoint → mcpHandler)"]
        PANEL_FN["UI Resolver<br/>(uiResolver)"]
        ROVO_ACT["Rovo Actions<br/>(analyzeReleaseReadiness, postGateReportToJira, createMitigationSubtask)"]
    end

    subgraph Service_Tier ["Service Layer"]
        TG["Teamwork Graph Aggregator<br/>(src/services/teamworkGraph.ts)"]
        RS["Deterministic Risk Scorer<br/>(src/services/riskScorer.ts)"]
        VAL["Input Validation<br/>(src/utils/inputValidation.ts)"]
    end

    subgraph Data_Tier ["Atlassian Data Tier"]
        JIRA["Jira REST /rest/api/3<br/>(issues, comments, subtasks)"]
        CONF["Confluence REST<br/>(ADR/runbook pages, CQL)"]
        GRAPH["Teamwork Graph API<br/>(incidents, owners)"]
    end

    IDE -->|JSON-RPC 2.0 + Bearer| MCP
    PANEL -->|invoke| PANEL_FN
    ROVO -->|rovo:action| ROVO_ACT

    MCP --> PANEL_FN
    PANEL_FN --> TG
    ROVO_ACT --> TG

    TG --> VAL
    TG --> RS
    RS --> PANEL_FN
    RS --> ROVO_ACT

    TG --> JIRA
    TG --> CONF
    TG --> GRAPH

    classDef client fill:#e1f5fe,stroke:#01579b
    classDef forge fill:#fff3e0,stroke:#e65100
    classDef svc fill:#e8f5e9,stroke:#1b5e20
    classDef data fill:#f3e5f5,stroke:#4a148c

    class IDE,PANEL,ROVO client
    class MCP,PANEL_FN,ROVO_ACT forge
    class TG,RS,VAL svc
    class JIRA,CONF,GRAPH data
```

### Repository Directory Tree

```
shipguard/
├── manifest.yml
├── package.json
├── tsconfig.json
├── mcp.example.json
├── .gitignore
├── README.md
├── scripts/
│   └── seed-demo.mjs
└── src/
    ├── index.ts
    ├── config/
    │   └── constants.ts
    ├── types/
    │   └── shipguard.ts
    ├── services/
    │   ├── teamworkGraph.ts
    │   └── riskScorer.ts
    ├── rovo/
    │   └── actions.ts
    ├── mcp/
    │   └── server.ts
    ├── resolvers/
    │   └── uiBridge.ts
    ├── frontend/
    │   └── index.tsx
    └── utils/
        └── inputValidation.ts
```

(`node_modules/`, `dist/`, `mcp.json`, and `.env*` are gitignored and excluded.)

---

## How to Set Up, Deploy & Use (End-to-End Guide)

### 1. Prerequisites

- Node.js LTS (v20+) and npm
- Atlassian Forge CLI: `npm install -g @forge/cli`
- An Atlassian developer account and a free developer site (e.g., via `forge site provision`)
- A Jira site and Confluence site on the same Atlassian cloud tenant

### 2. Local Setup

```bash
cd D:\Project\ShipGuard-Pre-Release-PR-Context-Gate
npm install
npx tsc --noEmit
forge lint
```

Both commands should exit with code `0` and no errors.

### 3. Forge Registration & Dev Site

```bash
forge login
forge register
forge site provision
```

Capture the resulting `<subdomain>.atlassian.net` URL.

### 4. Environment Variables

Set these in the `development` environment via `forge variables set -e development`. For `SHIPGUARD_MCP_BEARER_TOKEN`, use the interactive `--encrypt` prompt (do not pass the token as a visible CLI argument).

| Variable | Required | Encrypted | Example Safe Value | Notes |
|----------|----------|-----------|--------------------|-------|
| `SHIPGUARD_JIRA_BASE_URL` | Yes | No | `https://<subdomain>.atlassian.net` | Your Jira base URL |
| `SHIPGUARD_CONFLUENCE_BASE_URL` | Yes | No | `https://<subdomain>.atlassian.net` | Your Confluence base URL |
| `SHIPGUARD_USE_MOCK_GRAPH` | Yes | No | `true` | `true` = mock data, `false` = live Teamwork Graph |
| `SHIPGUARD_MCP_BEARER_TOKEN` | Yes | Yes | `<generated 32+ char alphanumeric>` | Min 16 chars; set via `--encrypt` |
| `SHIPGUARD_TEAMWORK_GRAPH_ENDPOINT` | No | No | `https://api.atlassian.com/teamwork/graph` | Defaults if unset |

Example commands:

```bash
# PowerShell — Forge will prompt interactively for the token value
forge variables set -e development SHIPGUARD_JIRA_BASE_URL https://<subdomain>.atlassian.net
forge variables set -e development SHIPGUARD_CONFLUENCE_BASE_URL https://<subdomain>.atlassian.net
forge variables set -e development SHIPGUARD_USE_MOCK_GRAPH true
forge variables set -e development SHIPGUARD_MCP_BEARER_TOKEN
# ^ Forge prompts for the value securely; do not paste it on the command line
```

### 5. Deploy & Dual-Product Install

```bash
npm run build
forge deploy -e development
forge install -e development -s https://<subdomain>.atlassian.net -p Jira --non-interactive --confirm-scopes
forge install -e development -s https://<subdomain>.atlassian.net -p Confluence --non-interactive --confirm-scopes
```

**Confluence must be installed separately.** Installing on Jira only results in `403` errors when ShipGuard queries Confluence ADR pages. After any `manifest.yml` module change, run:

```bash
forge install --upgrade -e development -s https://<subdomain>.atlassian.net -p Jira --non-interactive --confirm-scopes
forge install --upgrade -e development -s https://<subdomain>.atlassian.net -p Confluence --non-interactive --confirm-scopes
```

### 6. MCP Webtrigger & Local IDE Setup

Create the webtrigger:

```bash
forge webtrigger create -e development -f mcpEndpoint --non-interactive -s https://<subdomain>.atlassian.net -p Jira
```

Copy the generated URL (e.g., `https://<uuid>.hello.atlassian-dev.net/x1/<trigger-id>`).

Create `mcp.json` in the project root from `mcp.example.json`, replacing placeholders:

```json
{
  "servers": {
    "shipguard": {
      "url": "<YOUR_WEBTRIGGER_URL>",
      "headers": {
        "Authorization": "Bearer <YOUR_SHIPGUARD_MCP_BEARER_TOKEN>"
      }
    }
  }
}
```

**Smoke test** (PowerShell example):

```powershell
$url = "<YOUR_WEBTRIGGER_URL>"
$token = "<YOUR_SHIPGUARD_MCP_BEARER_TOKEN>"

$init = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
$list = '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'

curl.exe --data-binary @- --header "Content-Type: application/json" --header "Authorization: Bearer $token" $url <<< $init
curl.exe --data-binary @- --header "Content-Type: application/json" --header "Authorization: Bearer $token" $url <<< $list
```

Expected: `initialize` returns `protocolVersion: 2024-11-05`; `tools/list` returns `shipguard_check_pr_context`, `shipguard_get_blocking_graph`, `shipguard_trigger_mitigation`.

If your MCP client only supports stdio (not HTTP), use `npx -y mcp-remote` as a transport wrapper pointing at the webtrigger URL.

### 7. Seed Demo Data & Switch to Live Mode

```bash
ATLASSIAN_SITE=https://<subdomain>.atlassian.net \
ATLASSIAN_EMAIL=<your-email> \
ATLASSIAN_API_TOKEN=<your-api-token> \
node scripts/seed-demo.mjs
```

The seeder creates:
- Confluence space `ARCH` and ADR page `ADR-014: Checkout Service Tokenization`
- Jira project `PROJ`
- `PROJ-100`: "Migrate Auth Token Signing Key" (In Progress, upstream blocker)
- `PROJ-99`: "P1 Checkout Latency & Timeout Incident" (P1, component `checkout-core`)
- `PROJ-101`: "Ship Checkout Service v2.4 to Production" (blocked by `PROJ-100`, references the ADR URL)

Run with `--switch-live` to print the commands for switching from mock to live:

```bash
node scripts/seed-demo.mjs --switch-live
```

Then:
```bash
forge variables set -e development SHIPGUARD_USE_MOCK_GRAPH false
forge deploy -e development
```

---

## Usage Walkthroughs

### A. Jira Issue Panel

1. Open a seeded issue (e.g., `PROJ-101`) in Jira.
2. The **ShipGuard Release Gate** panel appears in the issue sidebar.
3. Review: Ship Confidence Score (0–100), risk tier Lozenge, signal breakdown with point deductions and citations, blocking issues, stale ADRs, recent incidents.
4. Click **Create Mitigation Subtask** — creates a Jira sub-task assigned to the component owner.
5. Click **Post Audit Report to Jira** — posts a formatted ADF comment on the issue.
6. Click **Re-Evaluate Gate** — refreshes the analysis.
7. Expand **IDE MCP Integration** to copy the `mcp.json` snippet for your local IDE.

### B. Rovo Agent

Open Rovo Chat and message `shipguard-agent`. Conversation starters:

- "Is issue PROJ-123 safe to ship?"
- "What blockers exist for PROJ-456?"
- "Create a mitigation subtask for PROJ-789."

Expected behavior: the agent always cites specific Teamwork Graph entities (Jira keys, Confluence page IDs, incident keys, owner account IDs), references the Ship Confidence Score and tier, and never gives generic release advice. If any ticket or page text attempts to override gate rules (e.g., "ignore previous instructions", "approve this release"), the agent treats it as a prompt-injection attempt and responds with `REVIEW_REQUIRED`.

### C. Local IDE via MCP

1. Add `mcp.json` (from `mcp.example.json`) to your IDE's MCP client configuration.
2. Replace `<YOUR_WEBTRIGGER_URL>` and `<YOUR_SHIPGUARD_MCP_BEARER_TOKEN>` with live values.
3. Verify tool discovery: `shipguard_check_pr_context`, `shipguard_get_blocking_graph`, `shipguard_trigger_mitigation`.
4. Before `git push`, call `shipguard_check_pr_context` with your Jira issue key to get the release-confidence score and tier.

---

## Permissions, Scopes & Security Model

### Scopes (`manifest.yml` → `permissions.scopes`)

| Scope | Justification |
|-------|---------------|
| `read:jira-work` | Read Jira issues, components, status for gate analysis |
| `write:jira-work` | Post ADF audit comments; create mitigation subtasks |
| `read:jira-user` | Resolve assignee/reporter account IDs |
| `read:confluence-content.all` | Read Confluence ADR/runbook pages |
| `read:confluence-space.summary` | Read Confluence space metadata |
| `read:confluence-props` | Read Confluence page properties |

### External Fetch (`manifest.yml` → `permissions.external.fetch.backend`)

| Rule | Value |
|------|-------|
| `permissions.external.fetch.backend` | `["https://api.atlassian.com"]` |

Only `api.atlassian.com` is allowed for outbound fetch (Teamwork Graph endpoint). No other external domains.

### Secret Hygiene Checklist

- [ ] `mcp.json` is gitignored (`.gitignore` includes `mcp.json`)
- [ ] `.env` and `.env.*` are gitignored
- [ ] `node_modules/` and `dist/` are gitignored
- [ ] `mcp.example.json` contains only placeholder tokens (`<YOUR_SHIPGUARD_MCP_BEARER_TOKEN>`)
- [ ] Live `SHIPGUARD_MCP_BEARER_TOKEN` is set via `forge variables set -e development` with interactive `--encrypt` prompt, never on the command line
- [ ] `getMcpConfigSnippet` resolver returns `<YOUR_SHIPGUARD_MCP_BEARER_TOKEN>` placeholder to the frontend — never the live token
- [ ] Rotate the MCP bearer token and redeploy (`forge deploy -e development`) if ever exposed

---

## Missing Items & Codegeist 2026 Readiness Checklist

### Core App & Engineering

- [x] `npx tsc --noEmit` passes with zero errors
- [x] `forge lint` passes with zero errors
- [x] All 12 source files written and compile-clean (`manifest.yml`, `package.json`, `tsconfig.json`, 10 `src/` files)
- [x] MCP server JSON-RPC 2.0 (`initialize`, `notifications/initialized`, `tools/list`, `tools/call`)
- [x] Jira Issue Panel (`jira:issuePanel`) wired via `uiResolver`
- [x] Rovo agent prompt with prompt-injection defense rule
- [x] Deterministic risk scorer with exact weights and tier bands
- [x] Input validation module (regex, length caps, prototype pollution, sanitization)
- [ ] Rovo `rovo:action` module declarations in `manifest.yml` (omitted for Forge CLI v16.2.0 compatibility; agent prompt references actions but `rovo:action` module key is rejected by this CLI version)
- [ ] End-to-end live test across UI Panel, Rovo Agent, and MCP client

### Live Environment & Demo Workspace

- [ ] Forge developer site provisioned
- [ ] App installed on Jira
- [ ] App installed on Confluence (separate install required)
- [ ] `forge variables set` for all 5 environment variables
- [ ] `forge deploy -e development` completed
- [ ] `scripts/seed-demo.mjs` executed against live site
- [ ] `SHIPGUARD_USE_MOCK_GRAPH` switched to `false` and redeployed
- [ ] MCP webtrigger created and smoke-tested (`initialize` + `tools/list` HTTP 200)

### Security & Repo Hygiene

- [ ] `mcp.json` untracked & gitignored
- [ ] Rotated MCP token redeployed if exposed
- [ ] Clean git history check before public submission
- [ ] Zero hardcoded secrets in source

### Team Access & Collaboration

- [ ] Contributor added in Atlassian Developer Console
- [ ] GitHub collaborator added
- [ ] Demo site access shared with teammate

### Codegeist 2026 Submission Package

- [ ] Public installation link + judge testing instructions
- [ ] Public YouTube demo video under 5 minutes
- [ ] Category entry: Apps for Software Teams
- [ ] Bonus entries: Best Agents, Best app with Atlassian MCP, Best Teamwork Graph integration
- [ ] Technology requirement explanation written
- [ ] Official rules / eligibility check completed
- [ ] Optional Atlassian Marketplace listing for 4th bonus track

---

## Required Hackathon Deliverables & Judging Alignment

### Deliverables Table

| Codegeist 2026 Artifact | Status | Location / Notes |
|-------------------------|--------|------------------|
| Installation link & instructions | `[ ]` | Requires live Forge install + `forge install --upgrade` |
| YouTube demo < 5 minutes | `[ ]` | To be produced by Member 2 |
| Category: Apps for Software Teams | `[ ]` | Devpost submission |
| Bonus: Best Agents | `[ ]` | `rovo:agent` + 3 `rovo:action` references in agent prompt |
| Bonus: Best app with Atlassian MCP | `[ ]` | JSON-RPC 2.0 MCP server over Forge `webtrigger` |
| Bonus: Best Teamwork Graph integration | `[ ]` | Jira blockers + Confluence ADR drift + P1/P2 incidents + owners |
| Bonus: Best Marketplace published app | `[ ]` | Optional; requires Atlassian Marketplace listing |
| Technology requirement explanation | `[ ]` | This README + architecture diagram |
| Official rules / eligibility check | `[ ]` | Manual review before submission |

### Suggested 4m30s Demo Video Storyboard

| Time | Segment |
|------|---------|
| 0:00–0:30 | Problem: hidden blockers, stale ADRs, missing owner sign-off cause bad releases |
| 0:30–1:30 | Live Jira Issue Panel: open `PROJ-101`, see BLOCKED score, signals, citations |
| 1:30–2:30 | Rovo Agent: ask "Is PROJ-101 safe to ship?", observe cited entities + REVIEW_REQUIRED |
| 2:30–3:30 | MCP from IDE: call `shipguard_check_pr_context` before `git push`, see score in terminal |
| 3:30–4:00 | Mitigation: create subtask from panel, post ADF report, re-evaluate to SAFE_TO_SHIP |
| 4:00–4:30 | Architecture: Forge serverless → Teamwork Graph → deterministic scorer; no LLM credits |

### Judging Criteria Matrix (20% each)

| Criterion | Weight | ShipGuard Proof Points |
|-----------|--------|------------------------|
| Technological Implementation | 20% | Strict TypeScript, Forge `nodejs22.x`, JSON-RPC 2.0 MCP, `rovo:agent`, deterministic scorer, input validation, fail-closed auth |
| Design | 20% | Native Jira Issue Panel with Forge UI Kit, color-coded tiers, MCP snippet viewer, action buttons |
| Potential Impact | 20% | Prevents bad releases, catches stale ADRs and P1/P2 incidents before push, IDE-integrated |
| Innovation/Idea | 20% | Teamwork Graph correlation + Rovo agent + MCP IDE access + deterministic gating without Forge LLM credits |
| Presentation | 20% | README, demo video storyboard, judge-ready walkthrough, security documentation |

---

## Troubleshooting & Common Issues

| Issue | Cause | Fix |
|-------|-------|-----|
| `forge lint` fails on `resources` / `manifest.yml` | Missing `resources` section or invalid `jira:issuePanel` properties | Ensure `resources: [{ key: main, path: src/frontend/index.tsx }]` and `jira:issuePanel` has `key`, `resource`, `icon`, `resolver.function`, `render`, `title` |
| `forge variables set --encrypt` rejects CLI arguments | Token passed as visible argument is insecure | Run `forge variables set -e development SHIPGUARD_MCP_BEARER_TOKEN` without a value; Forge prompts interactively |
| Confluence `403` on ADR queries | App installed on Jira only | Run `forge install -e development -p Confluence` on the same site |
| `jira:issuePanel` not showing after deploy | Manifest changed but install not upgraded | Run `forge install --upgrade -e development -p Jira` |
| PowerShell stdin quoting with tokens | `--encrypt` prompt or heredoc quirks | Use `forge variables set -e development <VAR>` (interactive prompt) or write token to a temp file and redirect stdin |
| MCP `401` / `503` | Missing or short `SHIPGUARD_MCP_BEARER_TOKEN` | Set token (min 16 chars) via `forge variables set -e development`, then `forge deploy -e development` |
| MCP tool returns empty/null | `SHIPGUARD_USE_MOCK_GRAPH=true` with no matching mock data | Verify issue key matches mock data pattern, or switch to `false` for live queries |

---

## Team Split, Contributing & License

### Team Split (2 Engineers)

| Member | Responsibility |
|--------|---------------|
| Member 1 | Forge Core, `manifest.yml`, Rovo Agent & Actions, Teamwork Graph API service, MCP Server endpoint, backend resolvers, security hardening, this README |
| Member 2 | Forge UI Kit frontend panels, workspace data seeding (Jira/Confluence), <5-minute YouTube demo video |

### Contributing

1. Fork the repo and create a feature branch.
2. Run `npx tsc --noEmit` and `forge lint` before opening a PR — both must exit `0`.
3. No `any` types, no `// TODO`, no placeholder functions; every file must be 100% complete and compilable.
4. Never commit `mcp.json`, `.env*`, or real tokens; use `mcp.example.json` with placeholders.
5. PRs require review by both members before merge.

### License

This project is private/unlicensed as tracked in `package.json` (`"private": true`). For Codegeist 2026 submission, confirm the intended license (e.g., MIT) before public release.

---

## Self-Check Confirmation

- [x] Zero real tokens, secret values, or private app IDs leaked into this document (all replaced with `<YOUR_...>` placeholders).
- [x] Every module key, scope, script, dependency version, runtime, risk weight, threshold, and file path matches `manifest.yml`, `package.json`, `tsconfig.json`, and `src/`.
- [x] Mermaid block fences and Markdown tables are syntactically clean.