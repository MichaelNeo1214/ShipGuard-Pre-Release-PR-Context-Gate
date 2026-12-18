# ShipGuard — Installation & Judge Trial Guide

Panduan ini menyiapkan **cara install**, **cara menguji**, dan **template link instalasi** untuk juri. Formatnya sengaja dibuat lengkap agar bisa langsung dipakai setelah nilai placeholder diisi oleh tim (site URL, app ID, webtrigger URL, dan kredensial akses).

> **Penting:** jangan pernah memasukkan bearer token, API token, email pribadi, atau `mcp.json` ke dokumentasi publik/Devpost/video. Semua nilai sensitif tetap di Forge environment variables atau kanal privat.

---

## 1. Status saat dokumentasi ini dibuat

- App ID sudah ada di `manifest.yml` (`ari:cloud:ecosystem::app/...`).
- Kode sudah lolos `npx tsc --noEmit`, `npm run build`, dan verifikasi mock workspace.
- **Belum terverifikasi dari environment ini:** `forge lint`, `forge deploy`, `forge install`, `forge webtrigger`, dan live MCP smoke test. Forge CLI tidak tersedia/login di environment kerja saat panduan ini dibuat.
- Karena itu, semua URL di bawah masih placeholder dan harus diisi setelah deploy nyata.

---

## 2. Informasi instalasi (isi sebelum dibagikan ke juri)

| Item | Nilai / placeholder |
|------|---------------------|
| Nama app | ShipGuard — Pre-Release & PR Context Gate |
| Environment Forge | `development` |
| Demo site (Jira + Confluence) | `<DEMO_SITE_URL>` |
| App ID | `<APP_ID_DARI_MANIFEST>` |
| Demo issue | `PROJ-101` |
| Demo mode | `SHIPGUARD_USE_MOCK_GRAPH=true` |
| Expected result | `20/100`, `BLOCKED`, `source: mock` |
| Install link Jira ( jika tersedia/ dibutuhkan) | `<JIRA_INSTALL_LINK>` |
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
   ```
3. Site Jira + Confluence Cloud pada tenant yang sama.
4. App sudah di-deploy di environment `development`.
5. Variable Forge sudah diset:
   ```powershell
   forge variables set -e development SHIPGUARD_JIRA_BASE_URL "https://<YOUR_SITE>"
   forge variables set -e development SHIPGUARD_CONFLUENCE_BASE_URL "https://<YOUR_SITE>"
   forge variables set -e development SHIPGUARD_USE_MOCK_GRAPH true
   forge variables set -e development SHIPGUARD_MCP_ENDPOINT_URL "<YOUR_WEBTRIGGER_URL>"
   forge variables set -e development SHIPGUARD_MCP_BEARER_TOKEN
   ```
6. Cek key variable tanpa menampilkan nilai:
   ```powershell
   forge variables list -e development --json
   ```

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

Jika deploy gagal karena scope baru (`search:confluence`), tambahkan approval:

```powershell
forge deploy -e development --non-interactive --approve MAJOR_VERSION_RULE
```

Lalu ulangi kedua perintah `forge install --upgrade`.

Verifikasi instalasi:

```powershell
forge install list -e development --json
```

Pastikan Jira dan Confluence keduanya terdaftar & up to date. Install di Jira saja tidak cukup untuk query Confluence.

---

## 5. Webtrigger MCP

Buat/cek endpoint:

```powershell
forge webtrigger create -e development -f mcpEndpoint -s $site -p Jira --non-interactive
forge webtrigger list -e development -s $site -p Jira
```

Simpan URL hasilnya sebagai:
- `SHIPGUARD_MCP_ENDPOINT_URL` (non-secret, untuk snippet panel), dan
- `mcp.json` lokal (jangan di-commit).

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

---

## 6. Panduan cepat untuk juri (bagikan ini)

### A. Panel Jira

1. Buka: `<DEMO_SITE_URL>/browse/PROJ-101`
2. Di sidebar issue, buka panel **ShipGuard Release Gate**.
3. Tunggu hingga analisis selesai.
4. Pastikan:
   - Lozenge: `BLOCKED`
   - Score: `20/100`
   - Data source: `Mock demo data (not live tenant state)`
   - Risk Signals:
     - `ACTIVE_BLOCKER` — `PROJ-100`, -35
     - `STALE_ADR` — ADR-014, page `123456789`, drift 47 hari, -20
     - `RECENT_COMPONENT_INCIDENT` — `PROJ-99`, P1, -25
   - Owner: Sarah Chen (`checkout-core`)
   - **Connected Context (20 entities)**: 9 Jira issues + 8 Confluence pages + 3 owners
   - Mitigasi menyitasi entity yang sama
5. Klik **Show IDE MCP Config**; pastikan hanya placeholder token yang muncul.
6. Opsional (pada issue disposable): klik **Create Mitigation Subtask**, **Post Audit Report to Jira**, lalu **Re-Evaluate Gate**.

### B. Rovo Agent

1. Buka Rovo Chat di demo site.
2. Pilih agent **ShipGuard Release Gatekeeper** (`shipguard-agent`).
3. Tanya: `Is issue PROJ-101 safe to ship?`
4. Expected: jawaban menyebut `PROJ-100`, ADR-014, `PROJ-99`, score `20`, tier `BLOCKED`, dan tidak menyatakan aman.

Prompt alternatif:
- `What blockers exist for PROJ-101?`
- `Create a mitigation subtask for PROJ-101.`

### C. MCP endpoint

Gunakan webtrigger URL & token dari tim (kanal privat):

```powershell
$url = "<YOUR_MCP_WEBTRIGGER_URL>"
$token = "<YOUR_SHIPGUARD_MCP_BEARER_TOKEN>"
$headers = @{ Authorization = "Bearer $token" }

$init  = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
$list  = '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
$call  = '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"shipguard_check_pr_context","arguments":{"issueKey":"PROJ-101"}}}'

Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $init
Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $list
Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $call
```

Expected:
- Tanpa auth → HTTP `401`
- `initialize` → `protocolVersion: 2024-11-05`
- `tools/list` → 3 tools (`shipguard_check_pr_context`, `shipguard_get_blocking_graph`, `shipguard_trigger_mitigation`)
- `shipguard_check_pr_context` → `score: 20`, `tier: BLOCKED`, `safeToShip: false`, `source: mock`

---

## 7. Edge-case yang bisa dicoba juri

| Skenario | Cara | Expected |
|----------|------|----------|
| Context mismatch | Kirim payload `issueKey` berbeda dari issue panel | Resolver menolak dengan error |
| Invalid issue key | MCP call dengan `issueKey: "bad key"` | JSON-RPC `-32602` |
| No auth MCP | POST ke webtrigger tanpa header | HTTP `401` |
| Notification | `notifications/initialized` tanpa `id` | HTTP `202`, body kosong |
| Non-HTTPS link | Data dengan URL bukan HTTPS | Dirender sebagai teks, bukan link |
| Done blocker | Lihat `PROJ-104` di evidence | Tidak masuk daftar blocker aktif |
| Runbook segar | Lihat `123456790` | Tidak dihitung stale ADR |
| ADR stale | Lihat `123456789` | Masuk `STALE_ADR`, drift 47 hari |
| MCP config | Klik tombol panel | Hanya placeholder token |

Daftar lengkap edge-case ada di `docs/ux-wireframe-flow.md`.

---

## 8. Lokal verification (sebelum deploy)

```powershell
npm install
node --check scripts/seed-demo.mjs
node --check scripts/verify-mock-workspace.mjs
node --check scripts/verify-edge-cases.mjs
npx tsc --noEmit
npm run build
npm audit
$env:SHIPGUARD_USE_MOCK_GRAPH = 'true'
node scripts/verify-mock-workspace.mjs
$env:SHIPGUARD_MCP_BEARER_TOKEN = '0123456789abcdef'  # test-only value
node scripts/verify-edge-cases.mjs
forge lint
```

Semua harus exit `0`. `forge lint` membutuhkan CLI/login yang tersedia.

---

## 9. Troubleshooting cepat

| Gejala | Penyebab | Solusi |
|--------|----------|--------|
| Panel kosong / no analysis | Install stale setelah manifest berubah | `forge install --upgrade` di Jira & Confluence |
| Confluence context kosong | App tidak terinstall di Confluence | Install/upgrade di Confluence |
| MCP 401 | Token berbeda / variable belum di-set | Cek `forge variables list` (tanpa nilai), update `mcp.json` privat, redeploy |
| `forge lint NOT_LOGGED_IN` | CLI belum login | `forge login` lalu ulangi |
| Demo tidak 20/BLOCKED | `SHIPGUARD_USE_MOCK_GRAPH` bukan `true` | Set ke `true`, redeploy |

---

## 10. Checklist sebelum dibagikan ke juri

- [ ] Placeholder `<DEMO_SITE_URL>`, `<APP_ID_DARI_MANIFEST>`, `<YOUR_MCP_WEBTRIGGER_URL>` sudah diisi.
- [ ] Link direct ke `PROJ-101` sudah diuji dari browser tanpa login tim.
- [ ] App terinstall di Jira **dan** Confluence.
- [ ] `forge install list` menunjukkan keduanya up to date.
- [ ] Panel menunjukkan `20/100 BLOCKED` dengan `Connected Context (20 entities)`.
- [ ] Rovo agent merespons starter prompt.
- [ ] MCP: 401 tanpa auth, 200 untuk initialize/tools/list, 202 untuk notification.
- [ ] Tidak ada token/email/URL privat di dokumen publik, video, atau screenshot.
- [ ] Rovo/MCP write actions diuji hanya pada issue disposable.
