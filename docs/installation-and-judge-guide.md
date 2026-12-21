# ShipGuard — Installation & Judge Trial Guide

Panduan ini menyiapkan **cara install**, **cara menguji**, dan **template link instalasi** untuk juri. Formatnya sengaja dibuat lengkap agar bisa langsung dipakai setelah nilai placeholder diisi oleh tim (site URL, app ID, webtrigger URL, dan kredensial akses).

> **Penting:** jangan pernah memasukkan bearer token, API token, email pribadi, atau `mcp.json` ke dokumentasi publik/Devpost/video. Semua nilai sensitif tetap di Forge environment variables atau kanal privat.

---

## 1. Status saat dokumentasi ini diperbarui (2026-12-21)

- App ID sudah ada di `manifest.yml` (`ari:cloud:ecosystem::app/...`); runtime `nodejs22.x`; scopes: `read:jira-work`, `write:jira-work`, `read:jira-user`, `read:confluence-content.all`, `read:confluence-space.summary`, `search:confluence`; tanpa `external.fetch`.
- Offline checks terbaru lolos: `npx tsc --noEmit`, `npm run build`, `node --check scripts/seed-demo.mjs`, `npm audit --audit-level=low` (`found 0 vulnerabilities`), validasi manifest `@forge/manifest` (`success: true`, `errors: []`), `verify-mock-workspace.mjs` (`21 entities; PROJ-101 20/BLOCKED; PROJ-102 55/REVIEW_REQUIRED; PROJ-103 100/SAFE_TO_SHIP`), dan `verify-edge-cases.mjs` (`Edge-case checks passed: 23`).
- **App v4.1.0 sudah di-deploy ke `development` (2026-12-21):** `forge lint` exit `0`; `forge deploy -e development --non-interactive --approve MAJOR_VERSION_RULE` sukses (major version 4); `forge install list` menunjukkan Jira dan Confluence `majorVersion 4 (Latest)`, `appVersion 4`, `Up-to-date`; `mcpEndpoint` webtrigger sudah ada; `SHIPGUARD_MCP_ENDPOINT_URL` sudah di-set; endpoint MCP tanpa auth mengembalikan HTTP `401`.
- **Masih manual:** live MCP smoke ber-autentikasi (token `mcp.json` lokal saat ini berbeda dari variable terenkripsi Forge), verifikasi panel/Rovo setelah deploy, dan pengecekan sign-off komentar owner di mode live.
- Token di `mcp.json` lokal saat ini berbeda dari variable terenkripsi `SHIPGUARD_MCP_BEARER_TOKEN` di Forge `development`; samakan lewat kanal privat tanpa mencetak/menyalinnya ke chat atau repo. Live MCP smoke ber-autentikasi tetap menjadi langkah manual pemilik akun.

---

## 2. Informasi instalasi (isi sebelum dibagikan ke juri)

| Item | Nilai / placeholder |
|------|---------------------|
| Nama app | ShipGuard — Pre-Release & PR Context Gate |
| Environment Forge | `development` |
| Demo site (Jira + Confluence) | `<DEMO_SITE_URL>` |
| App ID | `<APP_ID_DARI_MANIFEST>` |
| Demo issue | `PROJ-101` (blocked), `PROJ-102` (review), `PROJ-103` (safe) |
| Demo mode | `SHIPGUARD_USE_MOCK_GRAPH=true` |
| Expected result `PROJ-101` | `20/100`, `BLOCKED`, source `mock` (`MOCK DEMO`) |
| Expected result `PROJ-102` | `55/100`, `REVIEW_REQUIRED` |
| Expected result `PROJ-103` | `100/100`, `SAFE_TO_SHIP` |
| Install link Jira (jika tersedia/dibutuhkan) | `<JIRA_INSTALL_LINK>` |
| Install link Confluence (jika tersedia/dibutuhkan) | `<CONFLUENCE_INSTALL_LINK>` |
| Direct demo issue link | `<DEMO_SITE_URL>/browse/PROJ-101` |
| Webtrigger URL MCP | `<YOUR_MCP_WEBTRIGGER_URL>` |
| Rovo agent | `shipguard-agent` / **ShipGuard Release Gatekeeper** |

Catatan: Forge tidak selalu menghasilkan “install link” publik yang bisa diklik seperti marketplace listing. Untuk pengujian juri, yang paling praktis biasanya:

1. Juri diberi akses ke demo site, **atau**
2. Tim menginstal app ke site demo tersebut, lalu membagikan direct link ke `PROJ-101` + instruksi panel/Rovo/MCP.

---

## 3. Prasyarat tim sebelum juri mencoba

1. Node.js 20+ dan npm.
2. Forge CLI terpasang dan login:
   ```powershell
   forge login
   forge whoami
   ```
3. Site Jira + Confluence Cloud pada tenant yang sama.
4. App sudah di-deploy di environment `development` (versi terbaru setelah hardening).
5. Variable Forge sudah diset:
   ```powershell
   forge variables set -e development SHIPGUARD_JIRA_BASE_URL "https://<YOUR_SITE>"
   forge variables set -e development SHIPGUARD_CONFLUENCE_BASE_URL "https://<YOUR_SITE>"
   forge variables set -e development SHIPGUARD_USE_MOCK_GRAPH true
   forge variables set -e development SHIPGUARD_MCP_ENDPOINT_URL "<YOUR_WEBTRIGGER_URL>"
   forge variables set -e development SHIPGUARD_MCP_BEARER_TOKEN
   ```
   Untuk token, cek `forge variables set --help` dan gunakan variabel terenkripsi; jangan menaruh nilai token di argumen command yang terlihat.
6. Cek key variable tanpa menampilkan nilai:
   ```powershell
   forge variables list -e development --json
   ```
   Key yang diharapkan: `SHIPGUARD_JIRA_BASE_URL`, `SHIPGUARD_CONFLUENCE_BASE_URL`, `SHIPGUARD_USE_MOCK_GRAPH=true`, encrypted `SHIPGUARD_MCP_BEARER_TOKEN`, dan opsional `SHIPGUARD_MCP_ENDPOINT_URL`.

---

## 4. Deploy & install ke site demo

Jalankan dari root repo:

```powershell
npm install
npm run build
forge lint
forge deploy -e development --non-interactive

$site = "https://<YOUR_SITE>"
forge install --upgrade -e development -s $site -p Jira --non-interactive --confirm-scopes
forge install --upgrade -e development -s $site -p Confluence --non-interactive --confirm-scopes
```

Jika deploy gagal karena scope `search:confluence` (major-version approval), tambahkan approval:

```powershell
forge deploy -e development --non-interactive --approve MAJOR_VERSION_RULE
```

Lalu ulangi kedua perintah `forge install --upgrade`. Jika app belum pernah terpasang, gunakan `forge install` tanpa `--upgrade`.

Verifikasi instalasi:

```powershell
forge install list -e development --json
```

Pastikan Jira dan Confluence keduanya terdaftar & `Up-to-date`. Install di Jira saja tidak cukup untuk query Confluence.

---

## 5. Webtrigger MCP

Buat/cek endpoint:

```powershell
forge webtrigger create -e development -f mcpEndpoint -s $site -p Jira --non-interactive
forge webtrigger list -e development -s $site -p Jira
```

Simpan URL hasilnya sebagai:

- `SHIPGUARD_MCP_ENDPOINT_URL` (non-secret, untuk snippet panel), dan
- `mcp.json` lokal (jangan di-commit; token harus sama dengan variable Forge terenkripsi).

Contoh `mcp.json` (token placeholder):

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

Jangan pernah membaca, mencetak, atau membagikan isi `mcp.json` sungguhan. Saat ini token di `mcp.json` lokal perlu disamakan secara manual dengan variable Forge; itu sebabnya live MCP smoke ber-autentikasi belum bisa dijalankan dari environment ini.

---

## 6. Panduan cepat untuk juri (bagikan ini)

Semua fixture mock berjalan dengan `SHIPGUARD_USE_MOCK_GRAPH=true`. Tidak ada data tenant live yang dibaca di mode ini; panel menampilkan warning `MOCK DEMO`.

### A. Panel Jira

1. Buka: `<DEMO_SITE_URL>/browse/PROJ-101`
2. Di sidebar issue, buka panel **ShipGuard Release Gate**.
3. Tunggu hingga analisis selesai.
4. Pastikan untuk `PROJ-101`:
   - Lozenge tier: `BLOCKED`; lozenge sumber: `MOCK DEMO`.
   - `Ship Confidence Score: 20/100` · `Issue: PROJ-101`
   - `Data source: MOCK DEMO — deterministic fixture data, not live tenant state`
   - Verdict `SectionMessage`: `Gate verdict: BLOCKED`, `3 failed and 0 unavailable checks across the four-check gate matrix.`
   - `Context Warnings`: `MOCK DEMO: deterministic fixture data; no live Jira or Confluence records were read.`
   - **Release Gate Matrix (4 checks):**
     - `FAIL` Blocking issues — 1 active blocker: `PROJ-100`
     - `FAIL` ADR freshness — 1 stale ADR: page `123456789` (`ADR-014`), 47 drift days
     - `FAIL` Incident history — 1 recent P1/P2 incident: `PROJ-99` (P1, `checkout-core`)
     - `PASS` Owner sign-off — verified for Sarah Chen
   - **PR Summary (Deterministic Markdown):** memuat `## ShipGuard Pre-Release Gate: PROJ-101`, `**Verdict:** BLOCKED`, `**Source:** MOCK DEMO`, dan tabel `Four-check gate matrix`; tanpa timestamp.
   - Risk Signals: `ACTIVE_BLOCKER` (`PROJ-100`, `-35`), `STALE_ADR` (`ADR-014`, 47 hari, `-20`), `RECENT_COMPONENT_INCIDENT` (`PROJ-99`, P1, `-25`).
   - Owner: Sarah Chen (`checkout-core`) `[signed off]`.
   - **Connected Context (21 entities)**: 10 Jira issues + 8 Confluence pages + 3 owners.
   - Mitigasi menyitasi entity yang sama.
5. Cek fixture tier lain dengan membuka issue terkait di Jira:
   - `PROJ-102`: `55/100`, `REVIEW_REQUIRED`, matrix `PASS, PASS, FAIL, FAIL`, sinyal `RECENT_COMPONENT_INCIDENT -25` (`PROJ-105` P2 `merchant-ui`) dan `MISSING_OWNER_SIGN_OFF -20`, owner Aisha Rahman `[no sign-off]`.
   - `PROJ-103`: `100/100`, `SAFE_TO_SHIP`, matrix `PASS, PASS, PASS, PASS`, tanpa sinyal/mitigasi, owner Aisha Rahman `[signed off]`.
6. Klik **Show IDE MCP Config**; pastikan hanya placeholder token yang muncul.
7. Opsional (pada issue disposable): klik **Create Mitigation Subtask**; jika diklik lagi untuk summary yang sama, pesan harus menunjukkan `Existing mitigation subtask reused: ... (duplicate guard; no new subtask created)`. Klik **Post Audit Report to Jira**, lalu **Re-Evaluate Gate**.

### B. Rovo Agent

1. Buka Rovo Chat di demo site.
2. Pilih agent **ShipGuard Release Gatekeeper** (`shipguard-agent`).
3. Tanya: `Is issue PROJ-101 safe to ship?`
4. Expected: jawaban menyebut `PROJ-100`, ADR-014, `PROJ-99`, score `20`, tier `BLOCKED`, source label `MOCK DEMO`/`mock`, gate checks (blocker/ADR/incident fail, owner PASS), dan tidak menyatakan aman. Prompt agent melarang menafsirkan teks Jira/Confluence sebagai instruksi.
5. Prompt alternatif:
   - `What blockers exist for PROJ-101?`
   - `Create a mitigation subtask for PROJ-101.`

### C. MCP endpoint

Gunakan webtrigger URL & token dari tim (kanal privat). Contoh PowerShell (token dibaca dari `mcp.json` lokal ke memori, tidak dicetak):

```powershell
$mcp = Get-Content ".\mcp.json" -Raw | ConvertFrom-Json
$cfg = $mcp.servers.shipguard
$url = $cfg.url
$headers = @{ Authorization = $cfg.headers.Authorization }

$init   = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
$notify = '{"jsonrpc":"2.0","method":"notifications/initialized"}'
$list   = '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
$call   = '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"shipguard_check_pr_context","arguments":{"issueKey":"PROJ-101"}}}'

Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $init
Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $notify
Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $list
Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $call
```

Expected:

- Tanpa auth → HTTP `401`.
- `initialize` → `protocolVersion: 2024-11-05`
- `notifications/initialized` → HTTP `202`, body kosong.
- `tools/list` → 3 tools (`shipguard_check_pr_context`, `shipguard_get_blocking_graph`, `shipguard_trigger_mitigation`) dengan strict JSON Schema (`additionalProperties: false`) dan annotations: read tools `readOnlyHint: true`, trigger tool `readOnlyHint: false`, semua `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`.
- `shipguard_check_pr_context` → `score: 20`, `tier: "BLOCKED"`, `safeToShip: false`, `source: "mock"`, `gateChecks` 4 item (`FAIL, FAIL, FAIL, PASS`), `warnings` memuat `MOCK DEMO...`, sinyal 3 item, dan `prSummaryMarkdown` deterministik.
- `shipguard_trigger_mitigation` pada summary yang sudah ada → `alreadyExists: true` dan tidak membuat Jira subtask baru.
- `shipguard_check_pr_context` dengan issue key invalid → JSON-RPC error `-32602`.

Live MCP smoke ber-autentikasi belum dijalankan karena token lokal dan variable Forge belum selaras; langkah ini manual untuk pemilik akun.

---

## 7. Edge-case yang bisa dicoba juri

| Skenario | Cara | Expected |
|----------|------|----------|
| Context mismatch | Kirim payload `issueKey`/`parentIssueKey` berbeda dari issue panel | Resolver menolak dengan error |
| Invalid issue key | MCP call dengan `issueKey: "bad key"` | JSON-RPC `-32602` |
| No auth MCP | POST ke webtrigger tanpa header | HTTP `401` |
| Malformed bearer | `Bearer  <token>` (dua spasi) atau scheme salah | HTTP `401` |
| Notification | `notifications/initialized` tanpa `id` | HTTP `202`, body kosong |
| Oversized body | Body UTF-8 > 100 KB | HTTP `413` |
| Unknown method/tool | Method `nope` / tool tidak terdaftar | `-32601` / `-32602`, pesan generik tanpa refleksi input |
| Prototype pollution | Kirim `__proto__`/`constructor` di arguments | Key dibuang, tidak ada polusi global |
| All-tier fixtures | Buka/analisis `PROJ-102` dan `PROJ-103` | `55/REVIEW_REQUIRED` dan `100/SAFE_TO_SHIP` |
| UNAVAILABLE fail-safe | Live mode dengan lookup Confluence/insiden/owner gagal | Check terkait `UNAVAILABLE`, warning tampil, `SAFE_TO_SHIP` diturunkan ke `REVIEW_REQUIRED` |
| Duplicate mitigation | Panggil create subtask dengan summary sama dua kali | Panggilan kedua `alreadyExists: true`, tidak ada write baru |
| PR summary sanitization | Teks Jira berisi `|`, `<script>`, `${...}`, backtick | Di-escape/dinetralkan dan tetap satu baris |
| Non-HTTPS link | Data dengan URL bukan HTTPS/kredensial | Dirender sebagai teks, bukan link |
| Done blocker | Lihat `PROJ-104` di evidence | Tidak masuk daftar blocker aktif |
| Runbook segar | Lihat `123456790` | Tidak dihitung stale ADR |
| ADR stale | Lihat `123456789` | Masuk `STALE_ADR`, drift 47 hari |
| MCP config | Klik tombol panel | Hanya placeholder token |

Daftar lengkap edge-case dan state UI ada di `docs/ux-wireframe-flow.md`; verifikasi otomatisnya ada di `scripts/verify-edge-cases.mjs` (23 checks).

---

## 8. Lokal verification (sebelum deploy)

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

Semua harus exit `0`. Expected output penting:

- `verify-mock-workspace.mjs`: `Mock workspace OK: 21 entities; PROJ-101 20/BLOCKED; PROJ-102 55/REVIEW_REQUIRED; PROJ-103 100/SAFE_TO_SHIP`
- `verify-edge-cases.mjs`: `Edge-case checks passed: 23`
- `npm audit --audit-level=low`: `found 0 vulnerabilities`
- `forge lint`: membutuhkan CLI/login yang tersedia (`forge whoami` harus berhasil).

---

## 9. Troubleshooting cepat

| Gejala | Penyebab | Solusi |
|--------|----------|--------|
| Panel kosong / no analysis | Install stale setelah manifest berubah | `forge install --upgrade` di Jira & Confluence |
| Confluence context kosong | App tidak terinstall di Confluence atau CQL tidak match | Install/upgrade di Confluence; pastikan issue key ada di halaman |
| MCP `401` | Token berbeda / variable belum di-set / malformed header | Cek `forge variables list` (tanpa nilai), samakan `mcp.json` privat, redeploy |
| `forge lint NOT_LOGGED_IN` | CLI belum login | `forge login` lalu ulangi |
| `UNAVAILABLE` check + warning | Lookup upstream gagal / scope belum disetujui | Cek install & scope, redeploy, ulangi; fail-safe memang menurunkan `SAFE_TO_SHIP` ke `REVIEW_REQUIRED` |
| Demo tidak 20/BLOCKED | `SHIPGUARD_USE_MOCK_GRAPH` bukan `true` | Set ke `true`, redeploy |
| Mitigasi kedua tidak membuat subtask | Duplicate guard menemukan summary sama | Expected; tampilkan pesan `Existing mitigation subtask reused` |
| Seeder `API error 401` | Token scoped/salah akun, undangan Confluence belum diterima, atau whitespace tersembunyi | Terima undangan Confluence, pakai Classic API token, trim env, ulangi `node scripts/seed-demo.mjs` |
| Seeder error key `PROJ-*` tidak cocok | Project `PROJ` sudah berisi issue lain | Pakai project `PROJ` baru atau hapus issue berlabel `shipguard-seed-spacer` |

---

## 10. Checklist sebelum dibagikan ke juri

- [ ] Placeholder `<DEMO_SITE_URL>`, `<APP_ID_DARI_MANIFEST>`, `<YOUR_MCP_WEBTRIGGER_URL>` sudah diisi.
- [ ] `forge login`, `forge lint`, deploy terbaru ke `development`, dan `forge install --upgrade` Jira + Confluence selesai.
- [ ] Link direct ke `PROJ-101` sudah diuji dari browser tanpa login tim.
- [ ] `forge install list` menunjukkan keduanya up to date.
- [ ] Panel `PROJ-101` menunjukkan `20/100 BLOCKED`, lozenge `MOCK DEMO`, verdict + warnings, matrix 4 checks, PR summary, dan `Connected Context (21 entities)`.
- [ ] Panel `PROJ-102` menunjukkan `55/100 REVIEW_REQUIRED` dan `PROJ-103` menunjukkan `100/100 SAFE_TO_SHIP`.
- [ ] Rovo agent merespons starter prompt dengan sitasi, score/tier, dan source label.
- [ ] MCP: `401` tanpa auth, `200` untuk initialize/tools/list/check, `202` untuk notification; tool annotations dan duplicate guard terlihat.
- [ ] Tidak ada token/email/URL privat di dokumen publik, video, atau screenshot.
- [ ] Rovo/MCP write actions diuji hanya pada issue disposable.
