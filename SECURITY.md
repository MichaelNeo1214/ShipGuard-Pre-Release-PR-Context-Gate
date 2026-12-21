# Security Policy

## Supported Scope

This policy covers the ShipGuard Forge app in this repository (`manifest.yml`, `src/**`, and `scripts/**`) and its three entry points: the Jira issue panel, Rovo Agent/actions, and the MCP webtrigger.

## Implemented Security Model

- **Least-privilege manifest:** Scopes are limited to `read:jira-work`, `write:jira-work`, `read:jira-user`, `read:confluence-content.all`, `read:confluence-space.summary`, and `search:confluence`. No external fetch permission is declared. The app uses `@forge/api` `requestJira` / `requestConfluence` only.
- **Stateless processing:** The app stores no data in Forge Storage, databases, or external systems. No module-level caches hold tenant or user data. Raw owner sign-off comment bodies are processed in memory and are not returned, logged, or persisted.
- **Owner sign-off verification:** In live mode, when component owners exist, ShipGuard reads up to 100 recent comments on the target issue and treats sign-off as verified only when a comment author matches a component owner's account ID and the comment text matches `\bshipguard\s+sign[-\s]?off\b/i`. If comment lookup fails, `ownerSignOff` becomes `UNAVAILABLE` with a context warning; a would-be `SAFE_TO_SHIP` result is downgraded to `REVIEW_REQUIRED` (fail-safe). Mock mode uses deterministic fixture sign-offs and reads no live comments.
- **MCP authentication:** Requests require `Authorization: Bearer <token>`. The configured token must be at least 16 visible ASCII characters. Verification uses strict single-space `Bearer` parsing and fixed-length SHA-256 hash comparison with `crypto.timingSafeEqual`. Missing, short, invalid, or malformed credentials fail closed with HTTP `401`; query-string and JSON-body tokens are ignored.
- **MCP protocol hardening:** 100 KB UTF-8 byte limit, strict JSON-RPC 2.0 envelope checks, notification handling, runtime argument allowlists, strict JSON Schemas, generic errors, no untrusted method/tool name reflection, and explicit tool annotations (`readOnlyHint` true for read tools and false for the write tool; `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` for all tools).
- **Duplicate mitigation guard:** Before creating a subtask, `createMitigationSubtask` fetches the parent issue's `subtasks` and compares normalized summaries (trimmed, case-insensitive, collapsed whitespace). A matching existing subtask is returned with `alreadyExists: true` and no new Jira write occurs. This backs the MCP `idempotentHint` and protects against repeat clicks or retried tool calls.
- **Input and output handling:** Issue keys, project keys, and account IDs are regex-validated. Summaries reject control/bidi characters. Untrusted Jira/Confluence text strips C0/C1 controls, Unicode bidi overrides, zero-width characters, and line separators, neutralizes template markers, and truncates to 10,000 characters. The deterministic PR summary Markdown additionally escapes Markdown/table syntax and omits timestamps. Links and base URLs allow only plain HTTPS URLs without credentials. Upstream REST calls time out after 10 seconds.
- **Write-path safeguards:** UI resolvers are bound to the Forge issue context when present. `executeMitigation` recomputes analysis server-side and ignores client-supplied owner values. Mitigation creation re-validates inputs, resolves subtask issue types dynamically, checks HTTP response status, and reuses existing same-summary subtasks.
- **Authenticity and source labeling:** Every gate result carries `source` (`mock` or `live`), `warnings`, and a four-check `PASS|FAIL|UNAVAILABLE` gate matrix. UI/ADF/MCP outputs label `MOCK DEMO` versus `LIVE WORKSPACE`; incomplete context cannot certify `SAFE_TO_SHIP`.
- **Audit logging:** MCP calls, Rovo actions, and UI resolvers log structured metadata (surface, static action/tool name, outcome, status code, error category). Tokens, headers, issue keys, account IDs, display names, emails, comment text, and ticket text are not logged.
- **Secrets:** `SHIPGUARD_MCP_BEARER_TOKEN` is an encrypted Forge variable. `getMcpConfigSnippet` returns only a placeholder token. Local `mcp.json` and `.env*` files are ignored by Git and must stay untracked.

## MCP Write Authorization

A single bearer token authorizes all three MCP tools, including `shipguard_trigger_mitigation`, which can create Jira subtasks through app permissions. Treat the token as a write-capable secret. The duplicate guard makes repeat calls with the same normalized summary return the existing subtask, but the first call still writes to Jira. If read-only MCP access is needed, deploy a restricted variant that omits the write tool.

## Secret Handling and Rotation

1. Never commit `mcp.json`, `.env*`, tokens, emails, or real tenant URLs to documentation, screenshots, or videos.
2. If a bearer token is exposed or suspected exposed, rotate `SHIPGUARD_MCP_BEARER_TOKEN` in Forge variables, redeploy, and update the local `mcp.json` through a private channel. Align the local token only in memory/private tooling; never print it in terminal output or chat.
3. **Repository history finding:** Earlier commits in this repository's history contain bearer token material in `mcp.json`, `mcp.example.json`, and `manifest.yml` (redacted lengths recorded in `AUDIT_SECURITY_PRIVACY_REPORT.md`). Treat every token from that history as exposed: rotate it and rewrite/scrub Git history before making the repository public, or keep the repository private. This must be done manually; never print the token. A prior visibility check found the GitHub repository public, so treat this as an urgent manual action.
4. Follow least privilege for Forge and Atlassian account credentials used with `scripts/seed-demo.mjs`. The seeder reads credentials from environment variables and does not persist them.

## Reporting a Vulnerability

Report suspected vulnerabilities privately to `Fluxxanoire@proton.me`. Include the affected surface, reproduction steps, and impact. Do not include live bearer tokens, Atlassian API tokens, or private tenant data in the report.

## Manual and Organizational Actions

- Rotate any token found in Git history, update local `mcp.json` privately, and scrub/squash history before public release; revisit repository visibility.
- Log in to Forge and rerun `forge lint`, deploy the latest hardening to `development`, rerun both Jira and Confluence install upgrades, and complete live panel/Rovo/MCP smoke tests. Status 2026-12-21: `forge lint` exit `0`, app v4.1.0 deployed with `MAJOR_VERSION_RULE` approved, Jira + Confluence `Up-to-date` at major version 4, `mcpEndpoint` listed, `SHIPGUARD_MCP_ENDPOINT_URL` set, and unauthenticated MCP returned `401`; still complete authenticated live MCP smoke, owner sign-off comment detection, and duplicate-guard checks in the live browser/Rovo surfaces.
- Review `iframe-resizer@4.4.5`'s `postinstall` script if your collaboration policy requires install scripts to be disabled.
- This repository makes no claim of formal certification, penetration testing, or Marketplace approval.
