# Pre-launch security gate (PROJECT_SPEC.md §15)

CI (`.github/workflows/ci.yml`) runs every automated item on each pull request.
Run locally: `bun test`, then `bun run gate:http http://localhost:3000` (add `--prod` against `next start`).

| # | Check | How | Where |
|---|---|---|---|
| 1 | Every route and API signed out | HTTP: each page → sign-in redirect or 404; APIs → 401/403/405 | `scripts/security-gate.ts` |
| 2 | User B with user A's ids | Every data entry point (pages, Server Actions and routes call these) returns not-found; A unchanged | `tests/security/cross-tenant.test.ts`, plus per-feature integration tests |
| 3 | RLS as `app_user` | Select / insert as B, `app.user_id` unset | `tests/security/rls.test.ts` |
| 4 | Cross-tenant foreign keys | Voter → other user's document; image upload → other user's candidate | `tests/security/rls.test.ts` |
| 5 | Presign input | Wrong type, oversize, extra fields rejected by Zod | `tests/unit/upload-schema.test.ts`, `candidate-schema.test.ts` |
| 6 | Fake files and polyglots | Text-as-PDF, SVG, PNG-as-JPEG, JPEG+HTML polyglot rejected and the object deleted | `tests/integration/uploads.test.ts`, `candidates.test.ts`, `tests/security/abuse.test.ts` |
| 7 | Presign for another user's key | Keys only from rows loaded under `withUser`; never accepted from the client | `cross-tenant.test.ts` (`reviewPdfUrl`), schema tests (`key` field rejected) |
| 8 | `<img src=x onerror=alert(1)>` everywhere | Stored and returned verbatim; escaped in slip HTML; printed as text | `cross-tenant.test.ts`, `tests/unit/slips.test.tsx`; lint bans `dangerouslySetInnerHTML` |
| 9 | Headers | CSP nonce + `strict-dynamic`, no `unsafe-inline`/`unsafe-eval` for scripts (prod), HSTS, nosniff, XFO, COOP, no `X-Powered-By` | `scripts/security-gate.ts`. **Manual:** securityheaders.com grade on staging |
| 10 | Rate limits | Every limit allows exactly its budget then blocks; 429 body is a bare code | `tests/security/abuse.test.ts` |
| 11 | Webhook bad signature | 400, nothing deleted | `tests/integration/purge.test.ts`, `security-gate.ts` |
| 12 | Errors leak nothing | API error bodies are `{"error":"<code>"}`; no stacks, paths or SQL | `abuse.test.ts`, `security-gate.ts` |
| 13 | Dependencies | `bun audit --audit-level=high`; Next.js / React vs advisories | CI step. **Manual on each release:** advisories (see below) |
| 14 | Secrets in history | gitleaks over the full history | CI `gitleaks` job |
| 15 | Storage is private | Unsigned or tampered URL denied; CORS only for the app origin | `abuse.test.ts` (local S3). **Manual:** same two checks against production R2 |
| 16 | Delete list / delete all | Rows and objects gone; other user untouched | `documents.test.ts`, `purge.test.ts` |
| 17 | Reused session after sign-out | **Manual** (needs a real Clerk session) | — |
| 18 | OWASP ZAP baseline | **Manual** against staging | — |

## Advisory check (#13), last done 2026-11-30
- `bun audit`: no vulnerabilities at any level. The one moderate finding (GHSA-67mh-4wv8-2f99, old `esbuild` dev server, pulled in by the unused `drizzle-kit`) was removed with `drizzle-kit`. Migrations are hand-written SQL (`scripts/migrate.ts`).
- `next@16.4.6`: every published Next.js advisory is fixed in ≤ 16.4.5 (latest: 16.4.5 security release, 2026-11-03).
- `react`/`react-dom` bumped to **19.3.1**, the patched release for GHSA-xqc2-xf4c-x3h3 (RSC RCE). That advisory names `react-server-dom-*`, which Next ships compiled. Next 16.4.1 shipped its side (GHSA-673q-mjm6-r5xr) the same day. The app does not use `use cache`.
