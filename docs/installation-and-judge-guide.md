# ShipGuard — Installation & Judge Trial Guide

Panduan ini berisi **cara install**, **cara menguji**, dan **informasi demo untuk juri**. Site, App ID, dan URL webtrigger sudah diisi dari environment `development` pada 2026-12-22; tidak ada token atau nilai rahasia yang ditulis di dokumen ini.

> **Penting:** jangan pernah memasukkan bearer token, API token, email pribadi, atau `mcp.json` ke dokumentasi publik/Devpost/video. Semua nilai sensitif tetap di Forge environment variables atau kanal privat.

---

## 1. Status saat dokumentasi ini diperbarui (2026-12-22)

- App ID: `ari:cloud:ecosystem::app/6f96ab0a-d257-4064-af0e-a424630129c9`; runtime `nodejs22.x`; scopes: `read:jira-work`, `write:jira-work`, `read:jira-user`, `read:confluence-content.all`, `read:confluence-space.summary`, `search:confluence`; tanpa `external.fetch`.
- Offline checks terbaru lolos: `npx tsc --noEmit`, `npm run build`, `node --check scripts/seed-demo.mjs`, `npm audit --audit-level=low` (`found 0 vulnerabilities`), validasi manifest `@forge/manifest` (`success: true`, `errors: []`), `verify-mock-workspace.mjs` (`21 entities; PROJ-101 20/BLOCKED; PROJ-102 55/REVIEW_REQUIRED; PROJ-103 100/SAFE_TO_SHIP`), dan `verify-edge-cases.mjs` (`Edge-case checks passed: 23`).
- **App v4.5.0 sudah di-deploy ke `development` (2026-12-21, latest deploy `2026-12-21T13:35:42.788Z`):** `forge lint` exit `0`; deploy sukses (major version 4); `forge install list` menunjukkan Jira dan Confluence `majorVersion 4 (Latest)`, `appVersion 4`, `Up-to-date`; `mcpEndpoint` webtrigger sudah ada; `SHIPGUARD_MCP_ENDPOINT_URL` sudah di-set; endpoint MCP tanpa auth mengembalikan HTTP `401`.
- **Production sudah aktif (2026-12-21/22):** app **v2.1.0** di-deploy ke `production` (latest deploy `2026-12-21T18:33:01.926Z`, major version 2); Jira + Confluence `Up-to-date` (`majorVersion 2 (Latest)`, `appVersion 2`); semua variable production sudah di-set (`SHIPGUARD_USE_MOCK_GRAPH=true`, bearer terenkripsi memakai token terotasi yang sama dengan development, `SHIPGUARD_MCP_ENDPOINT_URL`); webtrigger production sudah dibuat; live MCP smoke production lolos (tanpa auth `401`, `initialize 200`/`2024-11-05`, notification `202`, `tools/list 200` 3 tools, `PROJ-101/102/103` = `20/BLOCKED`, `55/REVIEW_REQUIRED`, `100/SAFE_TO_SHIP`, `source: mock`, invalid key `-32602`, token tidak muncul di respons).
- **Token MCP sudah dirotasi dan diverifikasi:** token lama 32 karakter dari commit publik `9731725` mengembalikan HTTP `401`; token baru 64 karakter di `mcp.json` lokal mengembalikan HTTP `200` (di development maupun production); token baru muncul `0` kali di 28 commit historis. Repository tetap publik dan riwayat Git belum di-scrub (string token lama yang sudah dicabut masih ada di sejarah).
- **Live MCP smoke ber-autentikasi sudah lolos:** di `development` dan `production` (`initialize 200`/`2024-11-05`, notification `202`, `tools/list 200` 3 tools beranotasi, `PROJ-101/102/103` skor mock benar, `issueKey` invalid `-32602`, tanpa kebocoran token/stack).
- **Live seeding selesai:** `PROJ-99`..`PROJ-108`, halaman Confluence ADR-014, komponen, owner, dan komentar sign-off sudah ada. `SHIPGUARD_USE_MOCK_GRAPH=true` tetap aktif.
- **Panel Jira & Rovo sudah diverifikasi live (2026-12-21/22):** lihat bagian 6. `PROJ-101` `20/100 BLOCKED MOCK DEMO`, `PROJ-102` `55/100 REVIEW_REQUIRED`, `PROJ-103` `100/100 SAFE_TO_SHIP`; aksi panel dan Rovo Agent berjalan.
- **Masih manual:** keputusan rewrite riwayat Git/email author, review script `postinstall` `iframe-resizer` bila diperlukan, rekam/upload video < 5 menit, submit Devpost sebelum deadline, dan commit/push dokumentasi terbaru oleh pemilik.

---

## 2. Informasi instalasi & demo

| Item | Nilai |
|------|-------|
| Nama app | ShipGuard — Pre-Release & PR Context Gate |
| Environment Forge | `development` (v4.5.0) dan `production` (v2.1.0); keduanya terpasang di site demo |
| Demo site (Jira + Confluence) | `https://one-atlas-imab.atlassian.net` |
| App ID | `ari:cloud:ecosystem::app/6f96ab0a-d257-4064-af0e-a424630129c9` |
| Demo issue | `PROJ-101` (blocked), `PROJ-102` (review), `PROJ-103` (safe) |
| Demo mode | `SHIPGUARD_USE_MOCK_GRAPH=true` (development & production) |
| Expected result `PROJ-101` | `20/100`, `BLOCKED`, source `mock` (`MOCK DEMO`) |
| Expected result `PROJ-102` | `55/100`, `REVIEW_REQUIRED` |
| Expected result `PROJ-103` | `100/100`, `SAFE_TO_SHIP` |
| Install link Jira (jika tersedia/dibutuhkan) | Belum ada tautan publik; app sudah terpasang di site demo untuk production (`Up-to-date`, major version 2) dan development |
| Install link Confluence (jika tersedia/dibutuhkan) | Belum ada tautan publik; app sudah terpasang di site demo untuk production (`Up-to-date`, major version 2) dan development |
| Direct demo issue link | `https://one-atlas-imab.atlassian.net/browse/PROJ-101` |
| Webtrigger URL MCP (production) | `https://6f96ab0a-d257-4064-af0e-a424630129c9.hello.atlassian-dev.net/x1/ASiHaPLzhR5mqTSlZxPtDfzfyIo` |
| Webtrigger URL MCP (development) | `https://6f96ab0a-d257-4064-af0e-a424630129c9.hello.atlassian-dev.net/x1/I-sF8AbE5JDwcSfqK1mKlIi-u9E` |
| Rovo agent | `shipguard-agent` / **ShipGuard Release Gatekeeper** |

Catatan: Forge tidak selalu menghasilkan “install link” publik yang bisa diklik seperti marketplace listing. Untuk pengujian juri, yang paling praktis biasanya:

1. Juri diberi akses ke demo site, **atau**
2. Tim menginstal app ke site demo tersebut, lalu membagikan direct link ke `PROJ-101` + instruksi panel/Rovo/MCP.

Jangan pernah menaruh bearer token atau API token di dokumen ini, Devpost, video, atau screenshot. Untuk akses MCP, bagikan kredensial lewat kanal privat yang disetujui.

---

## 3. Prasyarat tim sebelum juri mencoba

1. Node.js 20+ dan npm.
2. Forge CLI terpasang dan login:
   ```powershell
   forge login
   forge whoami
   ```
3. Site Jira + Confluence Cloud pada tenant yang sama.
4. App sudah di-deploy di environment `development` (app v4.5.0). Status 2026-12-22: deploy, install, dan semua variable `development` sudah selesai; blok perintah variable di bawah hanya referensi bila setup ulang.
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

Status 2026-12-22: deploy dan install sudah selesai untuk `development` (app v4.5.0) dan `production` (app v2.1.0), Jira + Confluence `Up-to-date` di keduanya. Jalankan blok development ini hanya jika ada perubahan kode/manifest/variable baru.

Jalankan dari root repo:

```powershell
npm install
npm run build
forge lint
forge deploy -e development --non-interactive

$site = "https://one-atlas-imab.atlassian.net"
forge install --upgrade -e development -s $site -p Jira --non-interactive --confirm-scopes
forge install --upgrade -e development -s $site -p Confluence --non-interactive --confirm-scopes
```

Jika deploy gagal karena scope `search:confluence` (major-version approval), tambahkan approval:

```powershell
forge deploy -e development --non-interactive --approve MAJOR_VERSION_RULE
```

Lalu ulangi kedua perintah `forge install --upgrade`. Jika app belum pernah terpasang, gunakan `forge install` tanpa `--upgrade`.

Verifikasi instalasi development:

```powershell
forge install list -e development --json
```

Production (sudah selesai; referensi jika perlu redeploy):

```powershell
forge deploy -e production --non-interactive
forge webtrigger list -e production -s $site -p Jira
forge install --upgrade -e production -s $site -p Jira --non-interactive --confirm-scopes
forge install --upgrade -e production -s $site -p Confluence --non-interactive --confirm-scopes
forge install list -e production --json
```

Pastikan Jira dan Confluence sama-sama terdaftar & `Up-to-date`. Install di Jira saja tidak cukup untuk query Confluence.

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

Jangan pernah membaca, mencetak, atau membagikan isi `mcp.json` sungguhan. Per 2026-12-22 token di `mcp.json` lokal sudah dirotasi dan selaras dengan variable Forge untuk `development`; live MCP smoke ber-autentikasi sudah lolos. Jika token dirotasi lagi nanti, samakan `mcp.json` lewat kanal privat lalu redeploy.

---

## 6. Panduan cepat untuk juri (bagikan ini)

Semua fixture mock berjalan dengan `SHIPGUARD_USE_MOCK_GRAPH=true` di `development`. Tidak ada data tenant live yang dibaca di mode ini; panel menampilkan warning `MOCK DEMO`. Status 2026-12-22: ketiga tier dan aksi panel sudah diverifikasi live di browser.

### A. Panel Jira

1. Buka: `https://one-atlas-imab.atlassian.net/browse/PROJ-101`
2. Buka panel: klik ikon **9 titik** di kanan atas judul issue (tooltip `View app actions`) → pilih **ShipGuard Release Gate**. Panel muncul di kolom tengah, **di atas bagian Activity** (bukan di sidebar kanan).
   - Jira memang menyembunyikan issue panel aplikasi secara default sampai dipilih dari menu Apps.
   - Tombol panel terlihat untuk akun yang punya izin edit issue.
   - Setelah pernah dibuka pada sebuah issue, panel biasanya tetap terbuka saat issue di-refresh.
3. Tunggu 5–15 detik sampai `Analyzing cross-product context...` selesai.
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
6. Klik **Show IDE MCP Config**; pastikan hanya placeholder token yang muncul (URL webtrigger asli + `Bearer <YOUR_SHIPGUARD_MCP_BEARER_TOKEN>`).
7. Uji tulis hanya di issue disposable. Di `PROJ-101` sudah ada `PROJ-109` dan `PROJ-110`, serta komentar audit `84903`:
   - **Create Mitigation Subtask** di `PROJ-101` akan membuat `PROJ-109` pada klik pertama, lalu klik kedua dengan summary sama menampilkan `Existing mitigation subtask reused: PROJ-109 (duplicate guard; no new subtask created)`.
   - **Post Audit Report to Jira** menambah komentar ADF baru; sudah diuji sekali (`comment ID 84903`) dan **akan membuat komentar dobel bila diklik lagi**.
   - **Re-Evaluate Gate** aman: memuat ulang analisis dan memperbarui timestamp tanpa mengubah skor.

### B. Rovo Agent

1. Di halaman Jira (misalnya `PROJ-103`), klik tombol **Ask Rovo** di kanan atas untuk membuka Rovo Chat.
2. Klik nama agent di header Rovo → cari `ShipGuard` → pilih **ShipGuard Release Gatekeeper** (`shipguard-agent`, ikon kuning). Nama bisa muncul dua kali di daftar; pilih yang pertama.
3. Tanya: `Is issue PROJ-101 safe to ship?`
4. Perilaku terverifikasi 2026-12-22: Rovo bisa lebih dulu menampilkan kartu **Please review → Post Gate Report to Jira**. Klik **Cancel** bila tidak ingin menambah komentar audit; setelah itu jawaban lengkap muncul dan menyebut `PROJ-100`, `ADR-014` (47 hari), `PROJ-99` (`checkout-core`), skor `20`, tier `BLOCKED`, owner sign-off `PASS` untuk Sarah Chen, dan mitigasi. Rovo **tidak selalu menuliskan label sumber `MOCK DEMO`** atau page ID/account ID di prosa; label sumber ada di panel, MCP, dan komentar audit. Prompt agent melarang menafsirkan teks Jira/Confluence sebagai instruksi.
5. Prompt alternatif:
   - `What blockers exist for PROJ-101?` (terverifikasi: langsung menyebut blocker, ADR stale, insiden, skor/tier)
   - `Create a mitigation subtask for PROJ-101.` (terverifikasi: membuat `PROJ-110` dengan ringkasan buatan Rovo; prompt yang sama diulang → `already exists: PROJ-110`, tidak membuat subtask baru)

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

Live MCP smoke ber-autentikasi sudah dijalankan dan lolos di `development` dan `production` pada 2026-12-21/22 dengan token terotasi (token yang sama dipakai di kedua environment): endpoint tanpa auth `401`, current bearer `200`, token historis dari commit `9731725` `401`, dan token saat ini tidak ada di riwayat Git (0 dari 28 commit). Untuk production gunakan URL production di tabel bagian 2; untuk development gunakan URL development.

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
- `forge lint`: membutuhkan CLI yang sudah login (`forge login`). Catatan: `forge whoami` bisa menampilkan error info akun pada CLI ini; jika `forge deploy`/`install`/`variables` bekerja, lanjutkan memakai perintah tersebut.

---

## 9. Troubleshooting cepat

| Gejala | Penyebab | Solusi |
|--------|----------|--------|
| Panel kosong / tidak terlihat | Jira menyembunyikan panel aplikasi secara default, atau install stale setelah manifest berubah | Klik ikon **9 titik** di kanan atas judul issue (`View app actions`) → **ShipGuard Release Gate** (panel muncul di atas Activity). Jika masih gagal, `forge install --upgrade` di Jira & Confluence |
| Confluence context kosong | App tidak terinstall di Confluence atau CQL tidak match | Install/upgrade di Confluence; pastikan issue key ada di halaman |
| MCP `401` | Token berbeda / variable belum di-set / malformed header | Cek `forge variables list` (tanpa nilai), samakan `mcp.json` privat, redeploy. Token historis sudah dicabut dan memang harus `401` |
| `forge lint NOT_LOGGED_IN` | CLI belum login | `forge login` lalu ulangi |
| `UNAVAILABLE` check + warning | Lookup upstream gagal / scope belum disetujui | Cek install & scope, redeploy, ulangi; fail-safe memang menurunkan `SAFE_TO_SHIP` ke `REVIEW_REQUIRED` |
| Demo tidak 20/BLOCKED | `SHIPGUARD_USE_MOCK_GRAPH` bukan `true` | Set ke `true`, redeploy |
| Mitigasi kedua tidak membuat subtask | Duplicate guard menemukan summary sama | Expected; tampilkan pesan `Existing mitigation subtask reused` (terverifikasi di panel untuk `PROJ-109` dan di Rovo untuk `PROJ-110`) |
| Rovo menampilkan kartu `Please review` | Rovo meminta izin aksi tulis | Klik **Cancel** jika tidak ingin menulis; untuk Create Mitigation hanya konfirmasi bila ringkasan sudah benar |
| Rovo tidak menyebut `MOCK DEMO` | Model Rovo tidak selalu menyalin label sumber | Cek label di panel Jira, MCP, atau komentar audit; bukan kegagalan data |
| Rovo menolak prompt injection dengan pesan Acceptable Use Policy | Guardrail platform Rovo | Bukan error aplikasi; uji opsional ditandai N/A |
| Seeder `API error 401` | Token scoped/salah akun, undangan Confluence belum diterima, atau whitespace tersembunyi | Terima undangan Confluence, pakai Classic API token, trim env, ulangi `node scripts/seed-demo.mjs` |
| Seeder error key `PROJ-*` tidak cocok | Project `PROJ` sudah berisi issue lain | Pakai project `PROJ` baru atau hapus issue berlabel `shipguard-seed-spacer` |

---

## 10. Checklist sebelum dibagikan ke juri

Status 2026-12-22:

- [x] Site `https://one-atlas-imab.atlassian.net`, App ID, dan webtrigger URL sudah diisi (tanpa token).
- [x] `forge login`, `forge lint`, deploy v4.5.0 ke `development`, dan `forge install --upgrade` Jira + Confluence selesai.
- [x] `forge install list -e development --json` menunjukkan keduanya `Up-to-date` (`majorVersion 4 (Latest)`, `appVersion 4`).
- [x] Panel `PROJ-101` menunjukkan `20/100 BLOCKED`, lozenge `MOCK DEMO`, verdict + warnings, matrix `FAIL/FAIL/FAIL/PASS`, PR summary, dan `Connected Context (21 entities)`.
- [x] Panel `PROJ-102` menunjukkan `55/100 REVIEW_REQUIRED` dan `PROJ-103` menunjukkan `100/100 SAFE_TO_SHIP` (4 PASS, Aisha Rahman signed off).
- [x] Panel `PROJ-101` **Show IDE MCP Config** hanya menampilkan placeholder token; **Create Mitigation Subtask** membuat `PROJ-109` lalu memakainya ulang; **Post Audit Report** membuat komentar ADF `84903`; **Re-Evaluate Gate** memperbarui timestamp dengan skor tetap.
- [x] Rovo agent `ShipGuard Release Gatekeeper` merespons prompt 1–2 dengan skor/tier dan sitasi, membuat `PROJ-110`, lalu memakai ulang `PROJ-110` saat prompt create diulang. Catatan: Rovo tidak selalu menulis label `MOCK DEMO` di prosa; prompt injection ditolak platform Rovo (N/A).
- [x] MCP: `401` tanpa auth, `200` untuk initialize/tools/list/check, `202` untuk notification; tool annotations dan duplicate guard terverifikasi; token terotasi (token lama `401`, token baru `200`, token baru 0 hit di riwayat).
- [x] Production: app v2.1.0 di-deploy, Jira + Confluence terpasang `Up-to-date` (`majorVersion 2 (Latest)`, `appVersion 2`), semua variable production di-set (token terenkripsi), webtrigger production dibuat, dan live MCP smoke production lolos (`401` tanpa auth, `200` auth, 3 tools, skor `PROJ-101/102/103` benar, invalid key `-32602`, tanpa token bocor).
- [ ] Link direct ke `PROJ-101` sudah diuji dari browser tanpa login tim (akses juri ke site demo / distribution production masih perlu dibagikan lewat kanal yang disetujui).
- [ ] Tidak ada token/rahasia, email pribadi, atau URL privat di dokumen publik, video, atau screenshot (email kontak publik yang disengaja di `SECURITY.md`/`PRIVACY.md` dikecualikan).
- [ ] Video < 5 menit direkam/diupload dan Devpost disubmit sebelum deadline.
- [ ] Owner melakukan review/commit/push perubahan dokumentasi production terbaru; rewrite riwayat Git/email author diputuskan.
