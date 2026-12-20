# ShipGuard — UX Flow & Wireframe Panel UI Kit

Dokumen ini merangkum **alur UX** dan **wireframe** untuk panel ShipGuard Release Gate di Jira. Fokusnya adalah desain yang rapi memakai komponen **Forge UI Kit** (`@forge/react`), tanpa CSS kustom.

Panel ini adalah satu-satunya permukaan UI di repo (`manifest.yml` → `jira:issuePanel`). Semua state/perilaku di bawah mengikuti implementasi aktual di `src/frontend/index.tsx` dan resolver `src/resolvers/uiBridge.ts`.

---

## 1. Tujuan UX

Panel menjawab satu pertanyaan dengan cepat: **“Apakah issue ini aman di-ship?”**

Prinsip:

- **Native Atlassian:** gunakan komponen UI Kit, bukan HTML/CSS buatan sendiri.
- **Satu layar, concentric hierarchy:** skor + tier + verdict di atas, matriks gate dan bukti di tengah, aksi di bawah.
- **Jujur soal sumber data:** selalu tampilkan `MOCK DEMO` vs `LIVE WORKSPACE` dan context warnings.
- **Setiap sinyal punya sitasi:** issue key / page ID / incident key / owner.
- **Aksi jelas & aman:** resolver menghitung ulang di server; UI tidak pernah mengirim skor atau owner yang dipercaya; write action punya duplicate guard dan melaporkan `alreadyExists`.
- **Tidak ada false confidence:** check yang tidak bisa dibaca ditampilkan `UNAVAILABLE`, dan hasil `SAFE_TO_SHIP` diturunkan menjadi `REVIEW_REQUIRED`.

---

## 2. User flow (high level)

```mermaid
flowchart TD
    A[User membuka Jira issue] --> B[Panel ShipGuard Release Gate tampil]
    B --> C{view.getContext punya issue key?}
    C -- Tidak --> E[Error: context tidak terdeteksi + Try Again]
    C -- Ya --> D[invoke getGateAnalysis]

    D --> F{Analisis diterima?}
    F -- Tidak --> E
    F -- Ya --> G[Tampilkan header: tier + source lozenge + score + waktu]
    G --> H[Tampilkan verdict SectionMessage + Context Warnings]
    H --> I[Tampilkan Release Gate Matrix 4 checks + PR Summary]
    I --> J[Tampilkan Risk Signals, Blocking Issues & Context Drift, Owners, Mitigations]
    J --> K[Tampilkan Connected Context 21 entities]
    K --> L{Aksi user}
    L -- Create Mitigation Subtask --> M[invoke executeMitigation → subtask dibuat atau existing reused]
    L -- Post Audit Report to Jira --> N[invoke postReportToJira → comment ADF]
    L -- Re-Evaluate Gate --> D
    L -- Show/Hide IDE MCP Config --> O[invoke getMcpConfigSnippet → snippet placeholder]
```

Alur ini berlaku untuk tiga hasil utama: `BLOCKED`, `REVIEW_REQUIRED`, `SAFE_TO_SHIP` (fixture mock: `PROJ-101`, `PROJ-102`, `PROJ-103`). Perbedaan utama ada pada lozenge tier, warna verdict, isi matriks/sinyal/mitigasi, dan empty state.

---

## 3. Wireframe panel (Forge UI Kit)

Berikut wireframe tekstual. Tiap blok memetakan ke komponen UI Kit yang dipakai di `src/frontend/index.tsx`.

```
┌──────────────────────────────────────────────────────┐
│ ShipGuard Release Gate   [BLOCKED] [MOCK DEMO]       │  ← Heading h3 + Lozenge tier + Lozenge source
│ Ship Confidence Score: 20/100 · Issue: PROJ-101      │  ← Text + Text strong
│ Data source: MOCK DEMO — deterministic fixture data,  │  ← Text (label sumber)
│   not live tenant state                               │
│ Evaluated: <timestamp>                                │  ← Text
├──────────────────────────────────────────────────────┤
│ [Gate verdict: BLOCKED]                               │  ← SectionMessage appearance error/warning/success
│ Score 20/100 is below the release threshold and is    │
│ blocked. 3 failed and 0 unavailable checks across the │
│ four-check gate matrix.                               │
├──────────────────────────────────────────────────────┤
│ [Context Warnings]                                    │  ← SectionMessage warning (jika warnings.length > 0)
│ - MOCK DEMO: deterministic fixture data; no live ...  │
├──────────────────────────────────────────────────────┤
│ Release Gate Matrix (4 checks)                        │  ← Heading h4
│ [FAIL] Blocking issues - 1 active blocker(s): PROJ-100│  ← Lozenge + Text + evidence
│   - PROJ-100: Migrate Auth Token ... [In Progress]    │
│ [FAIL] ADR freshness - 1 stale linked ADR(s) detected.│
│   - 123456789 (ADR-014 ...): 47 drift days            │
│ [FAIL] Incident history - 1 recent P1/P2 incident(s)  │
│   - PROJ-99: P1 Checkout Latency ... (P1, checkout-core)
│ [PASS] Owner sign-off - Sign-off verified for Sarah Chen
│   - Sarah Chen (...): signed off                      │
├──────────────────────────────────────────────────────┤
│ PR Summary (Deterministic Markdown)                   │  ← Heading h4 + Text + CodeBlock language=text
│ Sanitized summary generated from this gate result ... │
│ ## ShipGuard Pre-Release Gate: PROJ-101               │
│ **Verdict:** BLOCKED · **Score:** 20/100 · **Source:** MOCK DEMO
│ ### Four-check gate matrix ...                        │
├──────────────────────────────────────────────────────┤
│ Risk Signals                                          │  ← Heading h4 (Box padding space.150)
│ • ACTIVE_BLOCKER (35 pts): ...                        │
│   - PROJ-100 — Migrate Auth Token ...                 │
│ • STALE_ADR (20 pts): ...                             │
│ • RECENT_COMPONENT_INCIDENT (25 pts): ...             │
│ (No risk deductions were detected.)                   │  ← empty state (PROJ-103)
├──────────────────────────────────────────────────────┤
│ Blocking Issues & Context Drift                       │
│ Blocker (upstream): PROJ-100 — ... [In Progress]      │  ← Link hanya jika HTTPS valid
│ Stale ADR: ADR-014 ... (page ID 123456789, 47 days)   │
│ Incident P1: PROJ-99 — ... [checkout-core]            │
│ Component owner: Sarah Chen (checkout-core) [signed off]
│ (empty state untuk tiap kategori bila tidak ada)      │
├──────────────────────────────────────────────────────┤
│ Recommended Mitigations                               │  ← hanya jika mitigations.length > 0
│ - Resolve or close blocking issue PROJ-100 ...        │
│   (Owner: <accountId> | Ref: Jira PROJ-100: ...)      │
├──────────────────────────────────────────────────────┤
│ Connected Context (21 entities)                       │  ← Heading h4 (mock workspace)
│ Jira PROJ-101: Ship Checkout ... [In Progress] — ...  │
│ Confluence 123456789: ADR-014 ... — links ...         │
│ Sarah Chen: Owner of checkout-core                    │
│ [Open entity]                                         │  ← Link hanya jika URL HTTPS valid
├──────────────────────────────────────────────────────┤
│ Actions                                               │  ← Heading h4 + Inline shouldWrap
│ [Create Mitigation Subtask] [Post Audit Report to Jira]
│ [Re-Evaluate Gate] [Show IDE MCP Config]              │
├──────────────────────────────────────────────────────┤
│ IDE MCP Integration (mcp.json)                        │  ← muncul hanya setelah toggle
│ Copy this HTTP MCP configuration ... token placeholder │
│ { "servers": { "shipguard": { ... } } }               │  ← CodeBlock language=json
└──────────────────────────────────────────────────────┘
```

**Catatan layout:** seluruh blok memakai `Stack space="space.200"` sebagai root, `Box padding="space.150"` (header `space.200`) per section, `Inline space="space.100" shouldWrap` untuk tombol, `SectionMessage` untuk verdict, warnings, error, dan success. Tidak ada file CSS.

---

## 4. UI states

| State | Komponen | Perilaku |
|-------|----------|----------|
| Loading awal | `Spinner` + `Text` | `Analyzing cross-product context for <issue>...` (`src/frontend/index.tsx:233-244`) |
| Context hilang | `SectionMessage appearance="error"` + `Button Try Again` | `Could not detect the Jira issue key...` (`index.tsx:126-149`, `246-263`) |
| Error resolver | `SectionMessage appearance="error"` | Pesan dipotong maks. 300 char (`getErrorMessage`) |
| Tanpa analisis | `SectionMessage appearance="warning"` | `No Gate Result` (`index.tsx:265-271`) |
| Verdict | `SectionMessage` appearance sesuai tier | `error` untuk `BLOCKED`, `warning` untuk `REVIEW_REQUIRED`, `success` untuk `SAFE_TO_SHIP` (`index.tsx:52-58`, `317-327`) |
| Context warnings | `SectionMessage appearance="warning"` | Daftar `analysis.warnings[]` (`index.tsx:329-337`) |
| Error aksi | `SectionMessage appearance="error"` | `Action Failed` saat aksi gagal, analisis tetap tampil (`index.tsx:339-343`) |
| Sukses aksi | `SectionMessage appearance="success"` | `Mitigation subtask created: <key>`; jika duplicate guard kena: `Existing mitigation subtask reused: <key> (duplicate guard; no new subtask created).`; atau `Audit report posted to Jira (comment ID: <id>).` (`index.tsx:151-200`, `345-349`) |
| Tier BLOCKED | `Lozenge appearance="removed"` | Merah (score < 50) |
| Tier REVIEW_REQUIRED | `Lozenge appearance="moved"` | Kuning (50–79 atau `UNAVAILABLE` fail-safe) |
| Tier SAFE_TO_SHIP | `Lozenge appearance="success"` | Hijau (score >= 80 dan semua check tersedia) |
| Source mock/live | `Lozenge` + `Text` | `MOCK DEMO` (`moved`) atau `LIVE WORKSPACE` (`success`) + penjelasan data source (`index.tsx:49-50`, `296-312`) |
| Gate matrix | `Lozenge` + `Text` | 4 baris (`Blocking issues`, `ADR freshness`, `Incident history`, `Owner sign-off`) dengan status `PASS`/`FAIL`/`UNAVAILABLE` dan evidence (`index.tsx:41-47`, `351-371`) |
| PR summary | `CodeBlock language="text"` | Markdown deterministik tanpa timestamp, sudah disanitasi/escaped (`index.tsx:373-382`) |
| Owner status | `Text` | `[signed off]` atau `[no sign-off]` untuk issue target (`index.tsx:467-481`) |
| Empty signals | `Text` | `No risk deductions were detected.` |
| Empty blockers | `Text` | `No active blocking Jira issues.` |
| Connected context | `Heading h4`, `Stack`, `Text`, `Link` | Daftar 21 entitas mock Jira/Confluence/owner; link hanya jika HTTPS valid (`index.tsx:498-521`) |
| MCP config | `CodeBlock language="json"` | Hanya placeholder token, tidak pernah token asli (`index.tsx:556-568`) |

---

## 5. Mapping komponen → kode

| Wireframe blok | Komponen Forge UI Kit | Lokasi |
|----------------|-----------------------|--------|
| Root layout | `Stack`, `Box` | `src/frontend/index.tsx:287-289`, `351`, `373`, `384`, `407`, `486`, `500`, `523`, `557` |
| Judul + tier + source | `Heading as="h3"`, `Inline`, `Lozenge` | `index.tsx:291-301` |
| Score/source/time | `Text`, `Text as="strong"` | `index.tsx:302-314` |
| Verdict + warnings | `SectionMessage`, `Stack` | `index.tsx:317-337` |
| Matrix 4 checks | `Heading as="h4"`, `Lozenge`, `Inline`, `Text` | `index.tsx:351-371` |
| PR summary | `Heading as="h4"`, `Text`, `CodeBlock` | `index.tsx:373-382` |
| Daftar sinyal/evidence | `Stack`, `Text` | `index.tsx:384-405` |
| Blocker/ADR/incident/owner | `Heading`, `Text`, `Link` | `index.tsx:407-483` |
| Mitigations | `Heading`, `Stack`, `Text` | `index.tsx:485-496` |
| Connected context | `Heading`, `Stack`, `Text`, `Link` | `index.tsx:498-521` |
| Tombol aksi | `Button`, `Inline shouldWrap` | `index.tsx:523-554` |
| Error/success | `SectionMessage` | `index.tsx:246-271`, `339-349` |
| Loading | `Spinner` | `index.tsx:233-244` |
| Link aman | `Link` + `isSafeHttpsUrl()` | `index.tsx:70-82` |
| MCP snippet | `CodeBlock` | `index.tsx:556-568` |

Resolver (`src/resolvers/uiBridge.ts`):

- `getGateAnalysis` (`:89-101`) — context-bound issue key, returns full `GateAnalysisResult` (termasuk `gateChecks`, `warnings`, `prSummaryMarkdown`, `source`).
- `executeMitigation` (`:108-155`) — context-bound, recomputes analysis, mengabaikan `ownerAccountId` dari client, memakai owner dari evidence server, meneruskan `alreadyExists`.
- `postReportToJira` (`:160-170`) — context-bound, memanggil Rovo action untuk ADF comment yang sudah memuat gate checks, warnings, dan source label.
- `getMcpConfigSnippet` (`:176-200`) — HTTP snippet dengan placeholder token; URL non-HTTPS jatuh ke placeholder.

---

## 6. Edge-case UI yang perlu terlihat hidup

Skenario ini dipakai saat demo/uji juri dan menjadi acuan pengujian:

1. **Blocked path (`PROJ-101`, mock default):** 3 sinyal aktif, `20/100`, `BLOCKED`, source `MOCK DEMO`, warning mock, matrix `FAIL, FAIL, FAIL, PASS`, owner Sarah Chen `[signed off]`, 21 entitas.
2. **Review path (`PROJ-102`):** `55/100`, `REVIEW_REQUIRED`, signal `RECENT_COMPONENT_INCIDENT -25` (`PROJ-105`) dan `MISSING_OWNER_SIGN_OFF -20`; matrix `PASS, PASS, FAIL, FAIL`; owner Aisha Rahman `[no sign-off]`.
3. **Clean path (`PROJ-103`):** semua check `PASS`, `100/100`, `SAFE_TO_SHIP`, verdict hijau, tidak ada sinyal/mitigasi, owner Aisha Rahman `[signed off]`, empty states tampil.
4. **UNAVAILABLE fail-safe:** jika lookup Confluence/incident/owner/sign-off gagal di live mode, check terkait `UNAVAILABLE`, warning tampil, dan hasil `SAFE_TO_SHIP` diturunkan ke `REVIEW_REQUIRED`.
5. **Stale ADR + runbook:** ADR lama memicu `-20`; runbook yang segar tetap tampil sebagai page tapi tidak dihitung stale.
6. **Done blocker:** issue blocker dengan status `Done` (`PROJ-104`) tidak tampil di daftar blocker aktif.
7. **Link tidak aman:** URL non-HTTPS atau dengan kredensial dirender sebagai teks, bukan `<a>`.
8. **Context mismatch:** payload `issueKey`/`parentIssueKey` yang beda dari context ditolak resolver.
9. **Duplicate mitigation:** klik **Create Mitigation Subtask** kedua kali dengan summary sama menampilkan pesan reused dan tidak membuat subtask baru (`alreadyExists: true`).
10. **PR summary aman:** teks Jira/Confluence dengan `|`, `<script>`, `${...}`, atau backtick tidak merusak Markdown tabel dan tidak lolos mentah.
11. **MCP config gagal:** `SectionMessage error` muncul, panel utama tetap usable.
12. **Aksi write gagal:** error action muncul tanpa menghilangkan analisis.

---

## 7. Accessibility & native feel

- Gunakan heading hierarki (`h3` → `h4`) agar pembaca layar memahami struktur.
- Lozenge menyampaikan status secara visual + tekstual (`BLOCKED`, `MOCK DEMO`, `FAIL`, dll.), bukan warna saja.
- Semua tombol punya label eksplisit; state disabled dipakai saat submit/loading.
- `shouldWrap` pada `Inline` menjaga tombol dan lozenge tidak terpotong di sidebar sempit.
- `Link` hanya untuk URL HTTPS valid; teks non-klik tetap terbaca.
- `SectionMessage` memberi judul eksplisit (`Gate verdict`, `Context Warnings`, `Action Failed`, `Success`) di samping teks.

---

## 8. Hubungan dengan deliverable lain

- **Wireframe ini** → desain UX + panel UI Kit.
- **Mock data 21 entitas** → mengisi panel dengan variasi state pada section 6 dan section “Connected Context”.
- **Panduan juri** → memakai wireframe ini sebagai “expected layout” saat verifikasi manual.
- **Edge-case test** → mengacu pada daftar state di section 6 dan `scripts/verify-edge-cases.mjs` (23 checks).
