# ShipGuard — Mock Workspace Entities

Fixture ini dipakai oleh `src/services/teamworkGraph.ts` saat `SHIPGUARD_USE_MOCK_GRAPH=true`. Tujuannya: membuat panel ShipGuard terlihat seperti workspace nyata dengan **21 entitas saling terhubung** (10 Jira issues, 8 Confluence pages, 3 component owners) dan menyediakan fixture untuk ketiga tier: `BLOCKED`, `REVIEW_REQUIRED`, dan `SAFE_TO_SHIP`.

Skor `PROJ-101` tetap `20/100` (`BLOCKED`) dari tiga sinyal:

- `ACTIVE_BLOCKER`: `PROJ-100` (−35)
- `STALE_ADR`: `ADR-014` / page `123456789`, 47 hari drift (−20)
- `RECENT_COMPONENT_INCIDENT`: `PROJ-99` P1 `checkout-core` (−25)
- `ownerSignOff`: `PASS` karena Sarah Chen (`checkout-core`) tercatat `signedOffFor: ['PROJ-101']`

Empat check gate (`blockers`, `adrFreshness`, `incidentHistory`, `ownerSignOff`) untuk `PROJ-101` adalah `FAIL, FAIL, FAIL, PASS`.

Fixture tier lain:

- `PROJ-102` (`merchant-ui`): `55/100` `REVIEW_REQUIRED` — `RECENT_COMPONENT_INCIDENT` `-25` dari `PROJ-105` (P2 `merchant-ui`) dan `MISSING_OWNER_SIGN_OFF` `-20` karena Aisha Rahman memiliki `merchant-ui` tetapi tidak memiliki sign-off untuk `PROJ-102`. Matrix: `PASS, PASS, FAIL, FAIL`.
- `PROJ-103` (`catalog-service`): `100/100` `SAFE_TO_SHIP` — tidak ada blocker, ADR stale, atau insiden P1/P2 untuk `catalog-service`; Aisha Rahman tercatat `signedOffFor: ['PROJ-103']`. Matrix: `PASS, PASS, PASS, PASS`.

Entitas lain memperkaya grafik/UX tetapi tidak menambah deduksi untuk `PROJ-101`:

- `PROJ-102` (downstream) tidak dimasukkan sebagai blocker `PROJ-101`.
- `PROJ-104` adalah blocker Done, jadi tidak aktif.
- `PROJ-105` (P2 `merchant-ui`) dan `PROJ-106` (P3 `checkout-core`) tidak memenuhi aturan insiden P1/P2 pada komponen target `PROJ-101`.
- `ADR-015` dan halaman non-ADR memiliki `lastModified` lebih baru dari tanggal dibuatnya `PROJ-101`, jadi tidak stale.
- Mode mock tidak membaca komentar Jira live; status sign-off berasal dari fixture `signedOffFor` di kode.

## 10 Jira issues

| Key | Summary | Status | Relasi utama |
|-----|---------|--------|--------------|
| `PROJ-101` | Ship Checkout Service v2.4 to Production | In Progress | Target `BLOCKED`; diblokir `PROJ-100`, terhubung ke 5 halaman ARCH |
| `PROJ-100` | Migrate Auth Token Signing Key | In Progress | Upstream blocker `PROJ-101`; assignee Daniel Park; tertaut ADR-014, runbook, ADR-009 |
| `PROJ-102` | Update Merchant Dashboard for v2.4 Release | In Progress | Target `REVIEW_REQUIRED`; komponen `merchant-ui`; tertaut release checklist & API contract |
| `PROJ-103` | Ship Catalog Service v1.8 to Production | In Progress | Target `SAFE_TO_SHIP`; komponen `catalog-service`; owner Aisha Rahman sudah sign-off |
| `PROJ-99` | P1 Checkout Latency & Timeout Incident | Open | Insiden P1 `checkout-core`; owner Sarah Chen; postmortem & on-call guide |
| `PROJ-104` | Complete Legacy Payment Gateway Decommission | Done | Blocker lama yang sudah selesai; tetap muncul di evidence tapi difilter UI |
| `PROJ-105` | P2 Merchant Dashboard Rendering Regression | Open | Insiden P2 pada `merchant-ui`; owner Aisha Rahman; memengaruhi `PROJ-102` |
| `PROJ-106` | P3 Checkout Logging Format Cleanup | To Do | Insiden P3 `checkout-core`; owner Sarah Chen |
| `PROJ-107` | Link Release Notes for Checkout v2.4 | Done | Tautan release; terhubung ke checklist & API contract |
| `PROJ-108` | Review Auth Service Token Contract | In Progress | Tautan auth; owner Daniel Park; tertaut ADR-014 & ADR-009 |

## 8 Confluence pages (space ARCH)

| Page ID | Title | Tipe | Relasi utama |
|---------|-------|------|--------------|
| `123456789` | ADR-014: Checkout Service Tokenization | ADR, stale 47 hari untuk `PROJ-101` | `PROJ-101`, `PROJ-100`, `PROJ-108` |
| `123456790` | Checkout Service Migration Runbook | Page, fresh | `PROJ-101`, `PROJ-100`, `PROJ-104` |
| `123456791` | ADR-015: Checkout Observability Events | ADR, fresh | `PROJ-101`, `PROJ-106`, `PROJ-107` |
| `123456792` | Postmortem PROJ-99: Checkout Latency Incident | Page, fresh | `PROJ-101`, `PROJ-99` |
| `123456793` | Checkout v2.4 Release Checklist PROJ-101 | Page, fresh | `PROJ-101`, `PROJ-102`, `PROJ-107` |
| `123456794` | ADR-009: Auth Token Rotation Policy PROJ-100 | ADR, stale untuk `PROJ-100` | `PROJ-100`, `PROJ-108` |
| `123456795` | Checkout API Contract PROJ-102 | Page, fresh | `PROJ-102`, `PROJ-107` |
| `123456796` | On-Call Guide PROJ-99 | Page, fresh | `PROJ-99`, `PROJ-106` |

## 3 component owners/users

| Nama | Account ID | Komponen | `signedOffFor` |
|------|------------|----------|----------------|
| Sarah Chen | `5f1a2b3c4d5e6f7a8b9c0d4f` | `checkout-core` | `['PROJ-101']` |
| Daniel Park | `5f1a2b3c4d5e6f7a8b9c0d2f` | `auth-service` | `['PROJ-108']` |
| Aisha Rahman | `5f1a2b3c4d5e6f7a8b9c0d5e` | `merchant-ui`, `catalog-service` | `['PROJ-103']` |

## Tampilan di panel

Section **Connected Context (21 entities)** menampilkan ketiga jenis node di atas sebagai daftar sitasi ringan (tanpa library graph). Link hanya dirender bila URL lulus validasi HTTPS (`isSafeHttpsUrl`). Panel juga menampilkan:

- Lozenge tier dan lozenge sumber `MOCK DEMO` (bukan `LIVE WORKSPACE`).
- `SectionMessage` verdict, `Context Warnings` berisi peringatan fixture mock, **Release Gate Matrix (4 checks)**, dan **PR Summary (Deterministic Markdown)**.
- Owner dengan status `[signed off]` atau `[no sign-off]` sesuai issue target.

Verifikasi otomatis:

```powershell
$env:SHIPGUARD_USE_MOCK_GRAPH = 'true'
npm run build
node scripts/verify-mock-workspace.mjs
```

Expected output: `Mock workspace OK: 21 entities; PROJ-101 20/BLOCKED; PROJ-102 55/REVIEW_REQUIRED; PROJ-103 100/SAFE_TO_SHIP`.
