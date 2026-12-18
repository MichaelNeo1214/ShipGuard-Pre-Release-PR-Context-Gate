# Security Policy

## Supported Scope

This policy covers the ShipGuard Forge app in this repository (`manifest.yml`, `src/**`, and `scripts/**`) and its three entry points: the Jira issue panel, Rovo Agent/actions, and the MCP webtrigger.

## Implemented Security Model

- **Least-privilege manifest:** Scopes are limited to `read:jira-work`, `write:jira-work`, `read:jira-user`, `read:confluence-content.all`, `read:confluence-space.summary`, and `search:confluence`. No external fetch permission is declared. The app uses `@forge/api` `requestJira` / `requestConfluence` only.
- **Stateless processing:** The app stores no data in Forge Storage, databases, or external systems. No module-level caches hold tenant or user data.
- **MCP authentication:** Requests require `Authorization: Bearer <token>`. The configured token must be at least 16 visible ASCII characters. Verification uses strict single-space `Bearer` parsing and fixed-length SHA-256 hash comparison with `crypto.timingSafeEqual`. Missing, short, invalid, or malformed credentials fail closed with HTTP `401`; query-string and JSON-body tokens are ignored.
- **MCP protocol hardening:** 100 KB UTF-8 byte limit, strict JSON-RPC 2.0 envelope checks, notification handling, runtime argument allowlists, strict JSON Schemas, generic errors, and no untrusted method/tool name reflection.
- **Input and output handling:** Issue keys, project keys, and account IDs are regex-validated. Summaries reject control/bidi characters. Untrusted Jira/Confluence text strips C0/C1 controls, Unicode bidi overrides, zero-width characters, and line separators, neutralizes template markers, and truncates to 10,000 characters. Links and base URLs allow only plain HTTPS URLs without credentials. Upstream REST calls time out after 10 seconds.
- **Write-path safeguards:** UI resolvers are bound to the Forge issue context when present. `executeMitigation` recomputes analysis server-side and ignores client-supplied owner values. Mitigation creation re-validates inputs and resolves subtask issue types dynamically.
- **Audit logging:** MCP calls, Rovo actions, and UI resolvers log structured metadata (surface, static action/tool name, outcome, status code, error category). Tokens, headers, issue keys, account IDs, display names, emails, and ticket text are not logged.
- **Secrets:** `SHIPGUARD_MCP_BEARER_TOKEN` is an encrypted Forge variable. `getMcpConfigSnippet` returns only a placeholder token. Local `mcp.json` and `.env*` files are ignored by Git and must stay untracked.

## MCP Write Authorization

A single bearer token authorizes all three MCP tools, including `shipguard_trigger_mitigation`, which creates Jira subtasks through app permissions. Treat the token as a write-capable secret. If read-only MCP access is needed, deploy a restricted variant that omits the write tool.

## Secret Handling and Rotation

1. Never commit `mcp.json`, `.env*`, tokens, emails, or real tenant URLs to documentation, screenshots, or videos.
2. If a bearer token is exposed or suspected exposed, rotate `SHIPGUARD_MCP_BEARER_TOKEN` in Forge variables, redeploy, and update the local `mcp.json` through a private channel.
3. **Repository history finding:** Earlier commits in this repository's history contain bearer token material in `mcp.json`, `mcp.example.json`, and `manifest.yml` (redacted lengths recorded in `AUDIT_SECURITY_PRIVACY_REPORT.md`). Treat every token from that history as exposed: rotate it and rewrite/scrub Git history before making the repository public, or keep the repository private. This must be done manually; never print the token.
4. Follow least privilege for Forge and Atlassian account credentials used with `scripts/seed-demo.mjs`. The seeder reads credentials from environment variables and does not persist them.

## Reporting a Vulnerability

Replace `<YOUR_SECURITY_CONTACT_EMAIL>` with your real security contact before publishing this repository or the Devpost submission.

Report suspected vulnerabilities privately to `<YOUR_SECURITY_CONTACT_EMAIL>`. Include the affected surface, reproduction steps, and impact. Do not include live bearer tokens, Atlassian API tokens, or private tenant data in the report.

## Manual and Organizational Actions

- Rotate any token found in Git history and scrub/squash history before public release.
- Add a `LICENSE` file and a matching `package.json` license field before making the repository public.
- Review `iframe-resizer@4.4.5`'s `postinstall` script if your collaboration policy requires install scripts to be disabled.
- Perform live Forge lint/deploy/install and live MCP smoke tests before submission.
- This repository makes no claim of formal certification, penetration testing, or Marketplace approval.
