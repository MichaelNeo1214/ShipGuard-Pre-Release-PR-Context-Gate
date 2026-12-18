# ShipGuard — Mock Workspace Entities

Fixture ini dipakai oleh `src/services/teamworkGraph.ts` saat `SHIPGUARD_USE_MOCK_GRAPH=true`. Tujuannya: membuat panel ShipGuard terlihat seperti workspace nyata dengan **20 entitas saling terhubung**, tanpa mengubah skor demo utama.

Mean skor `PROJ-101` tetap `20/100` (`BLOCKED`) dari tiga sinyal:

- `ACTIVE_BLOCKER`: `PROJ-100` (−35)
- `STALE_ADR`: `ADR-014` / page `123456789`, 47 hari drift (−20)
- `RECENT_COMPONENT_INCIDENT`: `PROJ-99` P1 `checkout-core` (−25)

Entitas lain memperkaya grafik/UX tetapi tidak menambah deduksi untuk `PROJ-101`:

- `PROJ-102` (downstream) tidak dimasukkan sebagai blocker `PROJ-101`.
- `PROJ-104` adalah blocker Done, jadi tidak aktif.
- `PROJ-105` (P2 `merchant-ui`) dan `PROJ-106` (P3 `checkout-core`) tidak memenuhi aturan insiden P1/P2 pada komponen target.
- `ADR-015` dan halaman non-ADR memiliki `lastModified` lebih baru dari tanggal dibuatnya `PROJ-101`, jadi tidak stale.

## 9 Jira issues

| Key | Summary | Status | Relasi utama |
|-----|---------|--------|--------------|
| `PROJ-101` | Ship Checkout Service v2.4 to Production | In Progress | Target; diblokir `PROJ-100`, terhubung ke 5 halaman ARCH |
| `PROJ-100` | Migrate Auth Token Signing Key | In Progress | Upstream blocker `PROJ-101`; assignee Daniel Park; tertaut ADR-014, runbook, ADR-009 |
| `PROJ-102` | Update Merchant Dashboard for v2.4 Release | To Do | Downstream dari `PROJ-101`; tertaut release checklist & API contract |
| `PROJ-99` | P1 Checkout Latency & Timeout Incident | Open | Insiden P1 `checkout-core`; owner Sarah Chen; postmortem & on-call guide |
| `PROJ-104` | Complete Legacy Payment Gateway Decommission | Done | Blocker lama yang sudah selesai; tetap muncul di evidence tapi difilter UI |
| `PROJ-105` | P2 Merchant Dashboard Rendering Regression | Open | Insiden P2 pada `merchant-ui`; owner Aisha Rahman |
| `PROJ-106` | P3 Checkout Logging Format Cleanup | To Do | Insiden P3 `checkout-core`; owner Sarah Chen |
| `PROJ-107` | Link Release Notes for Checkout v2.4 | Done | Tautan release; terhubung ke checklist & API contract |
| `PROJ-108` | Review Auth Service Token Contract | In Progress | Tautan auth; owner Daniel Park; tertaut ADR-014 & ADR-009 |

## 8 Confluence pages (space ARCH)

| Page ID | Title | Tipe | Relasi utama |
|---------|-------|------|--------------|
| `123456789` | ADR-014: Checkout Service Tokenization | ADR, stale 47 hari | `PROJ-101`, `PROJ-100`, `PROJ-108` |
| `123456790` | Checkout Service Migration Runbook | Page, fresh | `PROJ-101`, `PROJ-100`, `PROJ-104` |
| `123456791` | ADR-015: Checkout Observability Events | ADR, fresh | `PROJ-101`, `PROJ-106`, `PROJ-107` |
| `123456792` | Postmortem PROJ-99: Checkout Latency Incident | Page, fresh | `PROJ-101`, `PROJ-99` |
| `123456793` | Checkout v2.4 Release Checklist PROJ-101 | Page, fresh | `PROJ-101`, `PROJ-102`, `PROJ-107` |
| `123456794` | ADR-009: Auth Token Rotation Policy PROJ-100 | ADR, stale untuk `PROJ-100` | `PROJ-100`, `PROJ-108` |
| `123456795` | Checkout API Contract PROJ-102 | Page, fresh | `PROJ-102`, `PROJ-107` |
| `123456796` | On-Call Guide PROJ-99 | Page, fresh | `PROJ-99`, `PROJ-106` |

## 3 component owners/users

| Nama | Account ID | Komponen |
|------|------------|----------|
| Sarah Chen | `5f1a2b3c4d5e6f7a8b9c0d4f` | `checkout-core` |
| Daniel Park | `5f1a2b3c4d5e6f7a8b9c0d2f` | `auth-service` |
| Aisha Rahman | `5f1a2b3c4d5e6f7a8b9c0d5e` | `merchant-ui` |

## Tampilan di panel

Section **Connected Context (20 entities)** menampilkan ketiga jenis node di atas sebagai daftar sitasi ringan (tanpa library graph). Link hanya dirender bila URL lulus validasi HTTPS (`isSafeHttpsUrl`).

Verifikasi otomatis:

```powershell
$env:SHIPGUARD_USE_MOCK_GRAPH = 'true'
npm run build
node scripts/verify-mock-workspace.mjs
```

Expected output: `Mock workspace OK: 20 entities, PROJ-101 20/100 BLOCKED`.
