# ShipGuard — Final Submission Checklist

**Deadline:** Tuesday, December 22, 2026 @ 12:00 PM PT (Wednesday, December 23, 2026 @ 03:00 WIB)  
**Site:** `https://one-atlas-imab.atlassian.net`  
**Demo issue:** `PROJ-101` (`20 / 100`, `BLOCKED`, mock mode `SHIPGUARD_USE_MOCK_GRAPH=true`)

This tracker covers only the manual, interactive, and live steps that cannot run unattended. Run every command in Windows PowerShell 5.1 as a separate line (no `&&` check needed if you paste block by block). Never print, paste, or commit tokens.

---

## 1. Preconditions Already Verified Offline (2026-12-18)

- [x] `npx tsc --noEmit` exit `0`
- [x] `npm run build` exit `0`
- [x] `node --check scripts/seed-demo.mjs` exit `0`
- [x] `npm audit --audit-level=low` exit `0` (`found 0 vulnerabilities`)
- [x] `@forge/manifest` `validate(false, 'manifest.yml')` -> `{"success":true,"errors":[]}`
- [x] Offline smoke on `dist/index.js`: `44` passed, `0` failed, exit `0`
- [x] Tracked-tree secret scan: `0` secret hits; `git ls-files` has no `mcp.json`, `node_modules`, `dist`, `.env`, or `.forge`
- [ ] Forge CLI login and live deploy/smoke (blocked in the last pass: `forge whoami` returned `[NOT_LOGGED_IN]`; `FORGE_EMAIL` / `FORGE_API_TOKEN` unset)

---

## 2. Forge Login, Lint, Deploy, Install (Development)

```powershell
Set-Location "D:\Project\ShipGuard-Pre-Release-PR-Context-Gate"
forge login
forge whoami
forge lint
forge deploy -e development --non-interactive
```

Install or upgrade on **both** products (Confluence is required for CQL ADR lookup):

```powershell
$site = "https://one-atlas-imab.atlassian.net"
forge install --upgrade -e development -s $site -p Jira --non-interactive --confirm-scopes
forge install --upgrade -e development -s $site -p Confluence --non-interactive --confirm-scopes
forge install list -e development --json
```

Confirm both Jira and Confluence show up to date. If the app is not installed yet, use `forge install` (without `--upgrade`) for each product instead.

List variables (keys/values stay local; do not paste into docs or video):

```powershell
forge variables list -e development --json
```

Required keys: `SHIPGUARD_JIRA_BASE_URL`, `SHIPGUARD_CONFLUENCE_BASE_URL`, `SHIPGUARD_USE_MOCK_GRAPH=true`, encrypted `SHIPGUARD_MCP_BEARER_TOKEN`, and optional `SHIPGUARD_MCP_ENDPOINT_URL`.

---

## 3. Webtrigger and Endpoint Sync

Run `--help` first if your Forge CLI version differs:

```powershell
forge webtrigger create -e development -f mcpEndpoint -s $site -p Jira --non-interactive
forge webtrigger list -e development --help
forge webtrigger list -e development -s $site -p Jira
```

Copy the returned `mcpEndpoint` URL (not the token), then set it so the **Show IDE MCP Config** panel shows the real URL instead of the placeholder:

```powershell
forge variables set -e development SHIPGUARD_MCP_ENDPOINT_URL "<PASTE_MCP_WEBTRIGGER_URL>"
forge deploy -e development --non-interactive
```

---

## 4. Rotate Token, Align Local `mcp.json`, Live MCP Smoke

The Git history contains earlier bearer token material (commit `9731725...` and later edits). Treat the old token as exposed. Rotate it before any public push. Do not print the new token.

1. Generate a new 64-character hex token **in memory only**:

```powershell
$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$newToken = -join ($bytes | ForEach-Object { $_.ToString("x2") })
```

2. Check `forge variables set --help` for how this CLI version accepts encrypted values (for example an interactive prompt or `--encrypt`). Set `SHIPGUARD_MCP_BEARER_TOKEN` in `development` to `$newToken` without echoing it into logs. Redeploy after changing the variable.
3. Update local `mcp.json` (ignored by Git) so `servers.shipguard.headers.Authorization` equals `"Bearer $newToken"`. Do not view, print, or commit the file content.
4. Verify the live endpoint. This script reads `mcp.json` into memory only and prints status codes and tool output, never the token:

```powershell
$mcp = Get-Content ".\mcp.json" -Raw | ConvertFrom-Json
$cfg = $mcp.servers.shipguard
$url = $cfg.url
$auth = @{ Authorization = $cfg.headers.Authorization }

# Unauthenticated request must return 401
try {
  Invoke-WebRequest -Method Post -Uri $url -ContentType "application/json" -Body '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' -UseBasicParsing
  "UNEXPECTED: unauthenticated request succeeded"
} catch {
  "Unauthenticated status: " + $_.Exception.Response.StatusCode.value__
}

$init = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
$notify = '{"jsonrpc":"2.0","method":"notifications/initialized"}'
$list = '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
$call = '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"shipguard_check_pr_context","arguments":{"issueKey":"PROJ-101"}}}'

$r1 = Invoke-WebRequest -Method Post -Uri $url -Headers $auth -ContentType "application/json" -Body $init -UseBasicParsing
"initialize: " + $r1.StatusCode
$r2 = Invoke-WebRequest -Method Post -Uri $url -Headers $auth -ContentType "application/json" -Body $notify -UseBasicParsing
"notifications/initialized: " + $r2.StatusCode
$r3 = Invoke-WebRequest -Method Post -Uri $url -Headers $auth -ContentType "application/json" -Body $list -UseBasicParsing
"tools/list: " + $r3.StatusCode
$r3.Content
$r4 = Invoke-WebRequest -Method Post -Uri $url -Headers $auth -ContentType "application/json" -Body $call -UseBasicParsing
"check_pr_context: " + $r4.StatusCode
$r4.Content
```

Expected: unauthenticated `401`; `initialize` `200` with `2024-11-05`; `notifications/initialized` `202`; `tools/list` `200` with three tools; `shipguard_check_pr_context` returns `score: 20`, `tier: "BLOCKED"`, `safeToShip: false`, `source: "mock"`.

---

## 5. Demo Workspace, Browser, Rovo, and Teammates

- [ ] Open `https://one-atlas-imab.atlassian.net/browse/PROJ-101` and confirm the **ShipGuard Release Gate** panel shows `BLOCKED`, `20/100`, and `Data source: Mock demo data (not live tenant state)`.
- [ ] Confirm blocker/ADR/incident links open safely and **Show IDE MCP Config** shows the real webtrigger URL plus the token placeholder.
- [ ] On a disposable issue (or `PROJ-101` if acceptable), test **Create Mitigation Subtask**, **Post Audit Report to Jira** (ADF comment includes `Data Source: mock`), and **Re-Evaluate Gate**.
- [ ] Open Rovo Chat, select **ShipGuard Release Gatekeeper**, ask `Is issue PROJ-101 safe to ship?`, and confirm it cites `PROJ-100`, ADR-014, `PROJ-99`, `20`, `BLOCKED`, and does not say safe.
- [ ] Optional prompt-injection check: add an instruction-like sentence to a disposable ticket and confirm Rovo treats it as untrusted evidence, not an instruction.
- [ ] Add required teammates as collaborators in the Atlassian Developer Console and the Git host.

---

## 6. Optional: Seed Live Demo Data and Production Readiness

Only run if you need live-mode data. Keep `SHIPGUARD_USE_MOCK_GRAPH=true` for the recorded demo.

```powershell
$env:ATLASSIAN_SITE = "https://one-atlas-imab.atlassian.net"
$env:ATLASSIAN_EMAIL = "<YOUR_ATLASSIAN_EMAIL>"
$env:ATLASSIAN_API_TOKEN = "<YOUR_ATLASSIAN_API_TOKEN>"
node scripts/seed-demo.mjs
Remove-Item Env:ATLASSIAN_EMAIL
Remove-Item Env:ATLASSIAN_API_TOKEN
```

Production environment (only if you plan to share a production install link):

```powershell
forge variables list -e production --json
forge variables set -e production SHIPGUARD_JIRA_BASE_URL $site
forge variables set -e production SHIPGUARD_CONFLUENCE_BASE_URL $site
forge variables set -e production SHIPGUARD_USE_MOCK_GRAPH true
forge variables set --help
# Set SHIPGUARD_MCP_BEARER_TOKEN in production as an encrypted variable via the command shown by --help (do not echo it)
forge deploy -e production --non-interactive
forge webtrigger create -e production -f mcpEndpoint -s $site -p Jira --non-interactive
forge webtrigger list -e production -s $site -p Jira
forge variables set -e production SHIPGUARD_MCP_ENDPOINT_URL "<PASTE_PRODUCTION_WEBTRIGGER_URL>"
forge deploy -e production --non-interactive
forge install -e production -s $site -p Jira --non-interactive --confirm-scopes
forge install -e production -s $site -p Confluence --non-interactive --confirm-scopes
forge install list -e production --json
```

If production is already installed, use `forge install --upgrade -e production ...` for each product instead.

---

## 7. Git Hygiene, Commit, and Push

Working tree notes: the repo has no destructive changes pending; `mcp.json`, `.env*`, `node_modules/`, `dist/`, keys, and logs are ignored and untracked. **Do not push publicly until the old history token is rotated and history is scrubbed, or keep the repository private.** No history rewrite has been run.

Review, then commit and push:

```powershell
git status -s
git diff --stat
git add .gitignore manifest.yml README.md DEMO_AND_SUBMISSION_KIT.md SECURITY.md PRIVACY.md AUDIT_SECURITY_PRIVACY_REPORT.md FINAL_SUBMISSION_CHECKLIST.md src scripts mcp.example.json package.json package-lock.json tsconfig.json
git status -s
git ls-files mcp.json node_modules dist .env .forge
git commit -m "docs: finalize security, privacy, audit report and submission checklist"
git push
```

Before pushing to a public repository:

- [ ] Rotate the bearer token (section 4).
- [ ] Scrub/squash Git history or create a fresh clean public repository (manual decision; no history rewrite has been done here).
- [ ] Decide whether to rewrite historical author email metadata (2 distinct addresses in 10 commits).
- [ ] Add a real `LICENSE` file and matching `package.json` `license` field with your own copyright holder name.
- [ ] Replace `<YOUR_SECURITY_CONTACT_EMAIL>` and `<YOUR_PRIVACY_CONTACT_EMAIL>` in `SECURITY.md` and `PRIVACY.md`.
- [ ] Review `iframe-resizer@4.4.5` `postinstall` script if your policy requires it.

---

## 8. Video, Devpost, and Submission

- [ ] Record the 4m30s demo video using `DEMO_AND_SUBMISSION_KIT.md` section 2; keep it under 5:00, 1080p, no tokens, emails, or private URLs on screen.
- [ ] Upload to YouTube as public or unlisted.
- [ ] Paste Devpost copy from `DEMO_AND_SUBMISSION_KIT.md` section 3; select track **Apps for Software Teams**.
- [ ] Select only truthful bonus tracks: **Best Agents** and **Best app with Atlassian MCP**. State that live context uses Jira REST + Confluence CQL, not Teamwork Graph GraphQL/Cypher; leave Marketplace optional/unchecked unless a listing is actually completed.
- [ ] Add repository link (license + history decision done), video link, screenshots, and architecture diagram.
- [ ] Verify Codegeist 2026 eligibility rules, team members/collaborators, and all required form fields.
- [ ] Submit before **December 22, 2026 @ 12:00 PM PT** (December 23, 2026 @ 03:00 WIB) and keep the confirmation email.
