# Privacy Notice

This notice describes how the ShipGuard Forge app processes data. It is a technical disclosure, not legal advice. Review Atlassian's Data Processing Addendum, Marketplace requirements, and your organization's policies before publishing or commercial use.

## Scope

ShipGuard runs as an Atlassian Forge app on the customer's Atlassian site. It has three entry points: a Jira issue panel, Rovo Agent/actions, and an MCP webtrigger. The customer's Atlassian site is the source of workspace data.

## Data Accessed

When an analysis runs, ShipGuard reads the minimum data needed for the release gate:

- **Jira issue data:** issue key, issue ID, summary, status name and status category, assignee account ID, project key, components, created/updated timestamps, issue links, and labels.
- **Jira component data:** component names for the target issue and each component lead's account ID and display name.
- **Confluence content:** page ID, title, space key, content type, created/last-updated timestamps, links, and whether the title contains ADR keywords. Confluence search matches the issue key in page content.
- **Incident issues:** issue key, summary, status, severity/component labels, created timestamp, and link.
- **Jira owner sign-off comments (live mode only):** when component owners exist, ShipGuard requests the target issue's 100 most recent comments and reads each comment author's account ID and comment body (`text`/ADF text nodes) only to test whether that component owner wrote a comment matching the case-insensitive marker `\bshipguard\s+sign[-\s]?off\b` (for example `ShipGuard sign-off`). The comment body is processed in memory, is never returned in UI, Rovo, MCP, or ADF responses, and is not stored. If the comment read fails, `ownerSignOff` is marked `UNAVAILABLE` and the gate degrades fail-safe. Mock mode reads no live comments; its sign-off fixtures are fixed in code.

ShipGuard does **not** request email addresses, and the live target-issue query and data model do not request or carry reporter account IDs. It does not read attachments, comment edit history, or private user profiles. It does not search comments beyond the target issue's owner sign-off check.

## Purpose and Legal Basis

ShipGuard uses this data to compute a release-readiness score, show cited evidence and mitigations, verify owner sign-off, and create optional Jira comments or subtasks requested by an authorized user. The customer determines the purpose and legal basis for processing in its Atlassian workspace. ShipGuard does not sell data, use it for advertising, send it to an LLM, or train models on it.

## Storage, Residency, and Retention

- **No persistence:** ShipGuard stores no data in Forge Storage, Forge SQL, a database, or external systems. Processing is per-request in memory.
- **No external egress:** The manifest declares no external fetch permission. Data goes only to the customer's Atlassian Jira/Confluence APIs through `@forge/api` (`requestJira` / `requestConfluence`).
- **Personal Data Reporting API:** Because ShipGuard stores no personal data, Atlassian's Personal Data Reporting API cycle is not applicable today. If storage is ever added, the app must track retrieval timestamps, keep a single copy per account, exclude `unknown` account IDs, support erasure on uninstall, and report stored personal data as required.
- **Logs:** Application logs contain structured audit metadata (surface, static action/tool name, outcome, status code, error category) and provider HTTP status codes only. Tokens, headers, issue keys, account IDs, display names, emails, comment text, and ticket text are not written to app logs. Atlassian controls log retention for the Forge environment.
- **Seeder:** `scripts/seed-demo.mjs` runs locally. It reads Atlassian credentials from process environment variables and logs seeded demo identifiers and the site URL to the local terminal; it does not log the account display name or write a credential file. When run, it creates or reuses demo Jira issues/components and may add an owner sign-off Jira comment authored by the authenticated account; it also reads existing issue comments to avoid posting a duplicate sign-off comment.

## Sharing

ShipGuard shares data only with the customer's own Atlassian Jira and Confluence APIs. It does not share data with third parties or external AI providers. UI, Rovo/ADF, and MCP responses may show issue keys, summaries, page titles, incident keys, component names, readable account IDs, display names, and derived owner sign-off status (signed off / no sign-off / unavailable) to users who can invoke those surfaces. Raw owner comment bodies are not returned.

## Data Subject Rights

Because ShipGuard does not store data, there is no ShipGuard-side data copy to export or erase. The customer's Atlassian site administrator can manage workspace data, delete sign-off comments created by the seeder, and uninstall the app. Uninstalling the app stops all processing and leaves no stored ShipGuard data. For assistance, contact `Fluxxanoire@proton.me`.

## Contact and Changes

Update this notice and `AUDIT_SECURITY_PRIVACY_REPORT.md` if the app's data access, storage, logging, or third-party integrations change.
