# Execution plan

One feature per PR, small and reviewable. Branch `feat/<name>` → PR → merge → next.
Spec: [PROJECT_SPEC.md](../PROJECT_SPEC.md). Screen designs: [design/screens/](../design/screens/).

| PR | Feature | Design screen | Done when |
|---|---|---|---|
| 0 | Boilerplate: Next.js 16 + bun + Tailwind, hardened config, lint rules, fonts, tokens, design split | — | `bun run check` passes |
| 1 | Auth + security headers: Clerk (Google), `proxy.ts` CSP nonce + headers, `requireUser()`, sign-in | 07-login | Signed-out → redirect; headers present |
| 2 | DB + tenancy: Drizzle schema, roles + RLS migration, `withUser()`, RLS tests | — | User B can't read user A rows |
| 3 | App shell + settings | 14-settings | Two users keep different settings |
| 4 | Dashboard counts | 01-dashboard | Counts correct |
| 5 | Upload: R2, rate limit, `/api/uploads/init` + `complete`, magic bytes | 02-documents-new | Real PDF ok; fake `.pdf` rejected |
| 6 | Documents list, search, delete (row + R2) | 09-documents | Delete removes R2 object |
| 7 | OCR A: pdf.js render, grid detection, crop (+ tests) | — | 15 boxes/page on sample |
| 8 | OCR B: Tesseract `ben`, parser, validation, batch save | 08-process | 66 of 66 on sample |
| 9 | Review: virtual table, inline edit, source crop | 03-review | Edits persist |
| 10 | Candidates: photo/symbol re-encode upload | 04-candidates | Candidate with photo saved |
| 11 | Slip formats | 10-formats | Saved |
| 12 | Slip designs + live preview (4 & 6 per page) | 05-designs | Preview renders |
| 13 | Export: filters, print CSS, `export_log` | 06-export | Correct Bangla PDF |
| 14 | Clerk webhook, purge cron, delete-all-data | — | Data + R2 gone |
| 15 | Security gate tests (§15) + CI + gitleaks | — | All green |
| 16 | P1: company profile, press report | 13-company, 11-press | — |

Dropped: `12-users` (Clerk `UserProfile` replaces it, spec §2).

Deviation from spec: bun instead of pnpm; `bun test` instead of Vitest.
