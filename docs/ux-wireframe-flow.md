# ShipGuard — UX Flow & Wireframe Panel UI Kit

Dokumen ini merangkum **alur UX** dan **wireframe** untuk panel ShipGuard Release Gate di Jira. Fokusnya adalah desain yang rapi memakai komponen **Forge UI Kit** (`@forge/react`), tanpa CSS kustom.

Panel ini adalah satu-satunya permukaan UI di repo (`manifest.yml` → `jira:issuePanel`). Semua state/perilaku di bawah mengikuti implementasi aktual di `src/frontend/index.tsx` dan resolver `src/resolvers/uiBridge.ts`.

---

## 1. Tujuan UX

Panel menjawab satu pertanyaan dengan cepat: **“Apakah issue ini aman di-ship?”**

Prinsip:

- **Native Atlassian:** gunakan komponen UI Kit, bukan HTML/CSS buatan sendiri.
- **Satu layar, concentric hierarchy:** skor + tier di atas, bukti di tengah, aksi di bawah.
- **Jujur soal sumber data:** selalu tampilkan `mock` vs `live`.
- **Setiap sinyal punya sitasi:** issue key / page ID / incident key / owner.
- **Aksi jelas & aman:** resolver menghitung ulang di server; UI tidak pernah mengirim skor/owner dipercaya.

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
    F -- Ya --> G[Tampilkan header: tier + score + source + waktu]

    G --> H[Tampilkan Risk Signals]
    H --> I[Tampilkan Blocking Issues & Context Drift]
    I --> J[Tampilkan Recommended Mitigations]

    J --> K{Aksi user}
    K -- Create Mitigation Subtask --> L[invoke executeMitigation → subtask dibuat]
    K -- Post Audit Report --> M[invoke postReportToJira → comment ADF]
    K -- Re-Evaluate Gate --> D
    K -- Show/Hide IDE MCP Config --> N[invoke getMcpConfigSnippet → snippet placeholder]
```

Alur ini berlaku untuk tiga hasil utama: `BLOCKED`, `REVIEW_REQUIRED`, `SAFE_TO_SHIP`. Perbedaan hanya pada lozenge + daftar sinyal.

---

## 3. Wireframe panel (Forge UI Kit)

Berikut wireframe tekstual. Tiap blok memetakan ke komponen UI Kit yang dipakai di `src/frontend/index.tsx`.

```
┌──────────────────────────────────────────────┐
│ ShipGuard Release Gate        [BLOCKED]      │  ← Heading h3 + Lozenge (Stack + Inline)
│ Ship Confidence Score: 20/100 (PROJ-101)     │  ← Text + Text strong
│ Data source: Mock demo data / Live data      │  ← Text (label sumber)
│ Evaluated: <timestamp>                       │  ← Text
├──────────────────────────────────────────────┤
│ Risk Signals                                 │  ← Heading h4 (Box padding space.150)
│ • ACTIVE_BLOCKER (35 pts): ...               │  ← Stack per sinyal (Text strong + reason)
│   - PROJ-100 — Migrate Auth Token ...        │  ← evidence (Text)
│ • STALE_ADR (20 pts): ...                    │
│   - ADR-014 ... drift 47 days                │
│ • RECENT_COMPONENT_INCIDENT (25 pts): ...    │
│   - PROJ-99 P1 ...                           │
│ (No risk deductions were detected.)          │  ← empty state
├──────────────────────────────────────────────┤
│ Blocking Issues & Context Drift              │  ← Heading h4
│ Blocker (upstream): PROJ-100 — ... [In Prog] │  ← Text + Link HTTPS (validate URL)
│ Stale ADR: ADR-014 ... (page ID ..., 47 d)   │  ← Text + Link HTTPS
│ Incident P1: PROJ-99 — ... [checkout-core]   │  ← Text + Link HTTPS
│ Component owner: Sarah Chen (checkout-core)  │  ← Text
│ (No active blocking Jira issues.)            │  ← empty states
├──────────────────────────────────────────────┤
│ Recommended Mitigations                      │  ← Heading h4 (hanya jika ada)
│ - Rotate signing key (Owner: ... | Ref: ...) │  ← Text per mitigation
├──────────────────────────────────────────────┤
│ Connected Context (20 entities)              │  ← Heading h4 (mock workspace)
│ Jira PROJ-100: Migrate Auth Token ...        │  ← Text per linked entity
│ Confluence 123456789: ADR-014 ...            │
│ Sarah Chen: Owner of checkout-core           │
├──────────────────────────────────────────────┤
│ Actions                                      │  ← Heading h4 + Inline shouldWrap
│ [Create Mitigation Subtask] [Post Report]    │  ← Button (primary/secondary)
│ [Re-Evaluate Gate] [Show IDE MCP Config]     │
├──────────────────────────────────────────────┤
│ IDE MCP Integration (mcp.json)               │  ← muncul hanya setelah toggle
│ Copy config ... token placeholder            │  ← Text + CodeBlock language=json
└──────────────────────────────────────────────┘
```

**Catatan layout:** seluruh blok memakai `Stack space="space.200"` sebagai root, `Box padding="space.150"` per section, `Inline space="space.100" shouldWrap` untuk tombol, `SectionMessage` untuk error/success. Tidak ada file CSS.

---

## 4. UI states

| State | Komponen | Perilaku |
|-------|----------|----------|
| Loading awal | `Spinner` + `Text` | `Analyzing cross-product context for <issue>...` (`index.tsx:207-218`) |
| Context hilang | `SectionMessage appearance="error"` + `Button Try Again` | `Could not detect the Jira issue key...` (`index.tsx:112-116`, `220-237`) |
| Error resolver | `SectionMessage appearance="error"` | Pesan dipotong maks. 300 char (`getErrorMessage`) |
| Tanpa analisis | `SectionMessage appearance="warning"` | `No Gate Result` (`index.tsx:239-245`) |
| Error aksi | `SectionMessage appearance="error"` | `Action Failed` saat aksi gagal, analisis tetap tampil |
| Sukses aksi | `SectionMessage appearance="success"` | `Mitigation subtask created: <key>` / `comment ID: <id>` |
| Tier BLOCKED | `Lozenge appearance="removed"` | Merah (tier < 50) |
| Tier REVIEW_REQUIRED | `Lozenge appearance="moved"` | Kuning (50–79) |
| Tier SAFE_TO_SHIP | `Lozenge appearance="success"` | Hijau (>= 80) |
| Empty signals | `Text` | `No risk deductions were detected.` |
| Empty blockers | `Text` | `No active blocking Jira issues.` |
| Connected context | `Heading h4`, `Stack`, `Text`, `Link` | Daftar 20 entitas mock Jira/Confluence/owner; link hanya jika HTTPS valid (`index.tsx`, section baru) |
| MCP config | `CodeBlock` | Hanya placeholder token, tidak pernah token asli |

---

## 5. Mapping komponen → kode

| Wireframe blok | Komponen Forge UI Kit | Lokasi |
|----------------|-----------------------|--------|
| Root layout | `Stack`, `Box` | `src/frontend/index.tsx:247-248`, `249`, `283`, `306` |
| Judul + tier | `Heading as="h3"`, `Inline`, `Lozenge` | `index.tsx:251-255` |
| Score/source/time | `Text`, `Text as="strong"` | `index.tsx:257-267` |
| Section heading | `Heading as="h4"` | `index.tsx:285`, `308`, `383`, `395` |
| Daftar sinyal/evidence | `Stack`, `Text` | `index.tsx:289-301` |
| Link aman | `Link` + `isSafeHttpsUrl()` | `index.tsx:48-60`, `324-362` |
| Tombol aksi | `Button`, `Inline shouldWrap` | `index.tsx:397-421` |
| Error/success | `SectionMessage` | `index.tsx:221-235`, `271-281` |
| Loading | `Spinner` | `index.tsx:209-216` |
| MCP snippet | `CodeBlock` | `index.tsx:435` |

---

## 6. Edge-case UI yang perlu terlihat hidup

Skenario ini dipakai saat demo/uji juri dan menjadi acuan pengujian:

1. **Blocked path (default mock `PROJ-101`):** 3 sinyal aktif, `20/100`, `BLOCKED`, owner ada → tidak ada deduksi owner.
2. **Clean path (SAFE_TO_SHIP):** tidak ada blocker/ADR stale/insiden/owner missing → `100/100`, lozenge hijau, empty-state tampil.
3. **Review path:** 1 sinyal sedang → `REVIEW_REQUIRED`, lozenge kuning.
4. **Stale ADR + runbook:** ADR lama memicu `-20`; runbook yang segar tetap tampil sebagai page tapi tidak dihitung stale.
5. **Downstream blocker:** blocker arah `downstream` tetap ditampilkan dengan label direction.
6. **Done blocker:** issue blocker dengan status `Done` difilter dari daftar aktif.
7. **Link tidak aman:** URL non-HTTPS/ dengan kredensial dirender sebagai teks, bukan `<a>`.
8. **Context mismatch:** payload `issueKey` yang beda dari context ditolak resolver.
9. **MCP config gagal:** `SectionMessage error` muncul, panel utama tetap usable.
10. **Aksi write gagal:** error action muncul tanpa menghilangkan analisis.

---

## 7. Accessibility & native feel

- Gunakan heading hierarki (`h3` → `h4`) agar pembaca layar memahami struktur.
- Lozenge menyampaikan status secara visual + tekstual (`BLOCKED`, dll.), bukan warna saja.
- Semua tombol punya label eksplisit; state disabled dipakai saat submit/loading.
- `shouldWrap` pada `Inline` menjaga tombol tidak terpotong di sidebar sempit.
- `Link` hanya untuk URL HTTPS valid; teks non-klik tetap terbaca.

---

## 8. Hubungan dengan deliverable lain

- **Wireframe ini** → desain UX + panel UI Kit.
- **Mock data 20 entitas** → mengisi panel dengan variasi state pada section 6 dan section “Connected Context”.
- **Panduan juri** → memakai wireframe ini sebagai “expected layout” saat verifikasi manual.
- **Edge-case test** → mengacu pada daftar state di section 6.
