# Voter Slip Generator — Project Spec (Next.js, multi-tenant, security-first)

Version 1.0 · written 2026-11-30 · UI reference: the 14-screen Bangla design canvas
(https://claude.ai/artifact/Jmerr5FnkhYMPvEJZD7DK4)

---

## 0. How to use this file

- Build **one module at a time**. When you use an AI coding assistant, paste only the section you are working on (plus sections 6 and 7) and ask it to implement and test that module.
- Section 13 is the clock. Section 15 is the gate: nothing goes live with real voter data until every test there passes.
- Anything marked **[CONFIRM]** is a default I chose. Change it if you disagree (see section 17).
- This is an independent build. Do not copy code, assets or licensing logic from the old desktop app.

## 1. Scope and honest expectations

**Product.** A web app where each user uploads official voter-list PDFs, the app automatically crops each voter box, reads it with OCR, lets the user fix mistakes, then prints campaign voter slips with the candidate's photo, symbol and message.

**Multi-user rule.** Every user is their own tenant. Their documents, voters, candidates, formats, settings and company profile are invisible to every other user, enforced in the app **and** in the database.

**Honest expectations (read this).**
1. The 4-hour plan in section 13 delivers a working, secure **MVP core** (P0). It assumes an AI assistant writes most code and that you do not stop to debate decisions. Realistically, plan 6 to 8 hours and treat 4 hours as the aggressive path. Section 13.3 lists what to cut if you fall behind.
2. Nobody can promise "zero security bugs". What this spec gives you is defence in depth, a test gate (section 15), and a rule: **get an independent review or penetration test before loading real voter data at scale.** Voter lists contain names, parents' names, dates of birth, addresses and voter numbers.
3. OCR on Bangla is not perfect. The review screen (P0) exists because of this. Do not skip it.
4. Check Bangladesh Election Commission rules and local data-protection law for how voter lists may be stored and used. Get legal advice if the app is commercial.

**Priority order when goals conflict: security, then correctness of voter data, then speed, then features.**

## 2. Decisions (defaults) [CONFIRM]

| Topic | Default |
|---|---|
| Hosting | Vercel **Pro** (the free Hobby plan is non-commercial only) |
| Database | Postgres on **Neon**, Singapore region (closest to Dhaka) |
| Object storage | Cloudflare R2, private bucket |
| Login | Clerk, **Google only**, sign-up restricted to an allowlist (invite-only) |
| Tenancy | One tenant per user (`owner_id` = Clerk user id). Teams later |
| OCR and cropping | In the **browser** (Web Workers). No heavy server jobs |
| PDF output | Browser print to PDF using print CSS (vector, correct Bangla). One-click PDF later |
| UI language | Bangla only, Hind Siliguri font |
| Old "Users" screen | Dropped. Clerk profile replaces it. No admin/operator types in v1 |
| Old licence/expiry | Dropped |

## 3. Facts checked on 2026-11-30 (re-check at signup, prices change)

- **Vercel Hobby** is restricted to non-commercial personal use; commercial use needs Pro or Enterprise.
- **Cloudflare R2 free tier** (Standard storage): 10 GB-month, 1 million Class A and 10 million Class B operations per month, and no egress fees.
- **Clerk free (Hobby) plan**: about 50,000 monthly retained users; **MFA, removing Clerk branding and enterprise SSO need Pro**. Because we use Google login, Google's own 2-step verification protects accounts; consider Pro for Clerk-side MFA.
- **Next.js has had repeated critical advisories in 2026**, including remote code execution through the image optimizer, middleware/proxy bypasses, and a Server Components issue. Patched lines at the last check (14 Oct 2026): **16.4.1** and **15.5.28**. Always install the newest patched version and check https://nextjs.org/blog before deploying.

Consequences built into this spec: auth is checked in every data call (never only in the proxy/middleware), image optimization is turned off, `use cache` is not used, and dependency updates are automated.

## 4. Stack

| Layer | Choice | Why |
|---|---|---|
| Framework | Next.js (latest patched, App Router), TypeScript strict | Your choice; server components keep client JS small |
| Auth | Clerk (`@clerk/nextjs`), Google provider | Hosted, avoids writing auth |
| DB access | Drizzle ORM + Neon driver (pooled connection) | Parameterized queries, light, transaction support for RLS |
| Validation | Zod on every input | One schema shared by client and server |
| Storage | Cloudflare R2 via `@aws-sdk/client-s3` + presigner | S3-compatible, short-lived signed URLs |
| Rate limit | Upstash Redis + `@upstash/ratelimit` (free tier) | Simple, per user and per IP |
| PDF render | `pdfjs-dist` (latest, self-hosted worker) | Renders pages to canvas in the browser |
| Crop detection | Pure-JS grid detection on canvas (OpenCV.js only as fallback) | Small, fast, enough for ruled grids |
| OCR | `tesseract.js` with self-hosted Bangla (`ben`) data | Free, runs in the browser |
| Tables | TanStack Table + TanStack Virtual | Fast with thousands of rows |
| Errors | Sentry (PII scrubbed) | Observability without leaking voter data |
| Tests | `bun test` (unit), Playwright (end-to-end, cross-tenant) | Section 15 |
| Package manager | bun, lockfile (`bun.lock`) committed | Reproducible, fast installs |

## 5. Architecture

```
Browser (Next.js client islands only where needed)
  - pdf.js renders page -> canvas
  - grid detection -> crop boxes -> Tesseract workers (ben) -> parser
  - results saved in batches (server action, Zod-validated)
        |  HTTPS only
        v
Next.js on Vercel (region sin1)
  - proxy.ts: Clerk session, CSP nonce, security headers
  - Server Actions / route handlers: requireUser() -> withUser(userId, tx => ...)
        |                         |                      |
        v                         v                      v
 Neon Postgres (RLS)     Cloudflare R2 (private)    Upstash (rate limit)
 role app_user, no       keys u/<owner>/...         per-user + per-IP
 BYPASSRLS               presigned URLs 60-300 s
```

Rules:
- The browser never receives a database credential, an R2 credential, or a permanent file URL.
- The server never trusts an `owner_id`, an R2 key or a role sent by the client. They come from the Clerk session and the database.
- OCR runs on the user's device, so the server stays fast and cheap. The server treats OCR output as untrusted input and validates it.

## 6. Data model and tenancy

### 6.1 Roles
- `neondb_owner` (or your migration role): runs migrations only, **never** used by the running app, never present in Vercel runtime env.
- `app_user`: used by the app. `NOSUPERUSER NOBYPASSRLS`, only SELECT/INSERT/UPDATE/DELETE on app tables.

```sql
create role app_user login password '<generated, 32+ chars>' nosuperuser nobypassrls;
grant usage on schema public to app_user;
```

### 6.2 Schema (core)

```sql
create type gender as enum ('male','female');
create type doc_status as enum ('pending','uploaded','processing','ocr_done','reviewed');

create table user_settings (
  owner_id text primary key,
  serial_mode text not null default 'list_order'
    check (serial_mode in ('list_order','restart_1','custom_start')),
  serial_start int not null default 1 check (serial_start between 1 and 999999),
  digits text not null default 'bn' check (digits in ('bn','en')),
  paper text not null default 'A4' check (paper in ('A4','A3')),
  default_layout text not null default 'four_per_page'
    check (default_layout in ('four_per_page','six_per_page','portrait','landscape','no_poster')),
  ocr_lang text not null default 'ben' check (ocr_lang in ('ben','ben+eng')),
  retention_days int not null default 90 check (retention_days between 1 and 365),
  updated_at timestamptz not null default now()
);

create table company_profile (
  owner_id text primary key,
  name text check (char_length(name) <= 120),
  address text check (char_length(address) <= 300),
  mobile text check (char_length(mobile) <= 20),
  logo_key text,
  updated_at timestamptz not null default now()
);

create table voter_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  year int check (year between 2000 and 2100),
  election_type text,
  division_id int, district_id int, upazila_id int, union_id int,
  ward_no int check (ward_no between 1 and 99),
  area_name text check (char_length(area_name) <= 120),
  area_no text check (char_length(area_no) <= 20),
  gender gender not null,
  r2_key text not null unique,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  sha256 text,
  page_count int,
  expected_count int,
  status doc_status not null default 'pending',
  created_at timestamptz not null default now(),
  unique (id, owner_id)
);
create index on voter_documents (owner_id, created_at desc);

create table voters (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  document_id uuid not null,
  serial_no int not null check (serial_no > 0),
  name text not null check (char_length(name) <= 150),
  voter_no text not null check (voter_no ~ '^[0-9]{10,17}$'),   -- ASCII digits; display converts to Bangla
  father text check (char_length(father) <= 150),
  mother text check (char_length(mother) <= 150),
  profession text check (char_length(profession) <= 100),
  dob date,
  address text check (char_length(address) <= 400),
  page_no int not null,
  bbox jsonb not null,
  ocr_confidence real,
  needs_review boolean not null default false,
  reviewed boolean not null default false,
  unique (document_id, serial_no),
  foreign key (document_id, owner_id)
    references voter_documents (id, owner_id) on delete cascade   -- blocks cross-tenant references
);
create index on voters (owner_id, document_id, serial_no);
create index on voters (owner_id, needs_review) where needs_review;

create table candidates (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  position text not null check (char_length(position) <= 80),
  name text not null check (char_length(name) <= 120),
  symbol_name text check (char_length(symbol_name) <= 60),
  slogan text check (char_length(slogan) <= 200),
  election_date date,
  photo_key text, symbol_key text, logo_key text,
  created_at timestamptz not null default now()
);
create index on candidates (owner_id);

create table slip_formats (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  name text not null check (char_length(name) <= 80),
  header1 text, header2 text,
  body1 text, body2 text, body3 text,
  footer1 text, footer2 text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on slip_formats (owner_id);

create table export_log (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  filters jsonb not null, layout text not null, voter_count int not null,
  created_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  owner_id text not null,
  action text not null, entity text, entity_id text,
  ip_hash text,                      -- salted hash, never the raw IP
  at timestamptz not null default now()
);
```

Global read-only reference tables (no `owner_id`, no RLS, `grant select` only): `geo_division`, `geo_district`, `geo_upazila`, `geo_union`. Seed them from a public Bangladesh administrative dataset and check its licence. Ward numbers are plain integers.

### 6.3 Row-Level Security (database-level isolation)

```sql
do $$
declare t text;
begin
  foreach t in array array['user_settings','company_profile','voter_documents','voters',
                            'candidates','slip_formats','export_log','audit_log']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (owner_id = current_setting('app.user_id', true))
      with check (owner_id = current_setting('app.user_id', true))$p$, t);
  end loop;
end $$;

grant select, insert, update, delete on all tables in schema public to app_user;
-- audit log is append-only for the app:
revoke update, delete on audit_log from app_user;
```

If `app.user_id` is not set, `current_setting(..., true)` is null and **no rows match**. That is the safe default.

### 6.4 The only way the app touches data

```ts
// lib/db/tenant.ts  — the ONLY file allowed to import the raw db client
export async function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`); // true = this transaction only
    return fn(tx);
  });
}
```

- ESLint `no-restricted-imports` blocks importing the raw db client anywhere else.
- `lib/auth.ts` exports `requireUser()` (reads the Clerk session, throws if missing). **Every** server action, route handler and data function calls it first and passes the id to `withUser`.
- Return **404** (not 403) for another user's record id, so ids cannot be probed.
- Never cache per-user data in a shared cache. Mark authenticated pages dynamic.

## 7. Security spec (priority 1)

### 7.1 What we protect and from whom
- **Assets:** voter PII, candidate photos, user accounts, R2 files.
- **Threats:** another logged-in user reading your data (IDOR), anonymous access, malicious PDFs or images, XSS through voter text, leaked keys, vulnerable dependencies, abuse and scraping, accidental data loss.

### 7.2 Controls (each one is testable, see section 15)

**Authentication (Clerk)**
- Google provider only. Disable email/password and other providers.
- Restrict sign-up (allowlist or invite) so strangers cannot create accounts. Require verified email.
- Keep session lifetime short; sign-out must really end the session.
- Production Clerk instance with your own domain. Never ship test keys.
- Webhook `user.deleted` (and `user.updated` if used): verify the signature with Clerk's webhook helper before reading the body. On delete, remove all of that user's rows and R2 prefix `u/<id>/`.

**Authorization**
1. Layer 1: `requireUser()` in every server entry point.
2. Layer 2: every query goes through `withUser` (section 6.4).
3. Layer 3: Postgres RLS with `FORCE` and a non-bypass role (section 6.3).
4. Layer 4: composite foreign keys stop a row pointing at another tenant's parent.
5. The proxy/middleware only redirects unauthenticated visitors for convenience. **It is never the only check** (Next.js has had proxy bypass bugs).

**Input validation**
- Zod schema for every Server Action and route handler. Reject unknown fields (`.strict()`), enforce max lengths and enums.
- Normalize text: Unicode NFC, trim, strip control characters. Store voter numbers as ASCII digits.
- OCR output from the browser is treated as untrusted and validated exactly like typed input.
- Parameterized queries only (Drizzle). No string-built SQL.

**File upload (PDF, photos, symbols, logo)**
- Flow: `POST /api/uploads/init` (auth + rate limit + Zod: type, size) creates a `pending` row and returns a **presigned PUT** valid 60 to 300 seconds with `Content-Type` and `Content-Length` signed. Key is generated by the server: `u/<owner_id>/<kind>/<uuid>` (never from a filename).
- `POST /api/uploads/complete`: server `HEAD`s the object (size matches and under limit), reads the first bytes (`%PDF-` for PDFs; JPEG/PNG/WebP magic for images), then marks `uploaded`. Otherwise it deletes the object and the row.
- Limits: PDF 25 MB, image 5 MB. **No SVG, no AVIF, no GIF.**
- Images are re-encoded in the browser (canvas to JPEG/WebP) before upload: this strips EXIF/GPS and defeats polyglot files. Server still checks magic bytes.
- Downloads: presigned GET generated only after loading the record under `withUser`; TTL 60 to 300 seconds; never expose the key.
- R2: bucket private, no public URL or public custom domain, API token scoped to this one bucket, CORS limited to the app origin, lifecycle rule deletes incomplete uploads and `tmp/` after 1 day.
- Cleanup job: delete `pending` rows and objects older than 1 hour.

**PDF and OCR safety**
- Use the latest `pdfjs-dist` (v6+ contains no eval; on older versions set `isEvalSupported: false`). Self-host the pdf.js worker and the Tesseract worker, core and `ben` data under `/public` (no third-party CDN, so CSP can stay strict).
- Rendering happens in the user's own browser with their own file, so a malicious PDF can only affect that user's tab. Still, never render PDFs from other users.

**XSS and output encoding**
- Use React's default escaping. **No `dangerouslySetInnerHTML`** anywhere (lint rule).
- Voter names, addresses, slogans and candidate names are user data: they must show as plain text in the UI, the slip preview, and print/PDF output.

**HTTP headers (set in `proxy.ts` / `next.config`)**
- `Content-Security-Policy` with a per-request nonce: `default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic' 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' blob: data: <R2 + Clerk image hosts>; connect-src 'self' <Clerk + R2 + Sentry>; style-src 'self' 'unsafe-inline'; font-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'`. Add the exact Clerk domains from Clerk's CSP guide. `wasm-unsafe-eval` is needed only for Tesseract's WebAssembly.
- `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-site`.
- `Cache-Control: private, no-store` on every authenticated page and API response.
- `poweredByHeader: false`; no production source maps; custom error pages that never show stack traces.

**Next.js specific hardening**
- Pin to the newest patched Next.js and React (check the advisories page).
- `images: { unoptimized: true }` (no image optimizer, which removes a whole class of 2026 RCE bugs). Do **not** enable Cache Components or `use cache`.
- Use `import 'server-only'` in all server modules; only `NEXT_PUBLIC_` variables may reach the browser, and no secret may use that prefix.
- Server Actions: keep the default Origin check; set `serverActions.allowedOrigins` to your domain only.
- For route handlers that use cookies and change data, require `Origin` to equal your domain and use POST only.

**Abuse protection**
- Upstash rate limits (per user id and per IP hash): upload init 20/hour, OCR batch saves 120/hour, exports 30/hour, settings writes 60/hour, webhook endpoint IP-limited. Return 429 with no detail.

**Secrets and config**
- Secrets only in Vercel encrypted env vars. Separate values for preview and production. `.env*` in `.gitignore`. Run `gitleaks` in CI and before the first push.
- Rotate the R2 token, database password and Clerk secret when anyone leaves the project.
- The migration credential lives only on your machine or CI, never in the deployed runtime.

**Logging, privacy and retention**
- Log events (who, what, entity id), **never** voter names, numbers, addresses or photo keys. Scrub Sentry events (`beforeSend`) and turn off request-body capture.
- `audit_log` records upload, delete, export, settings change, sign-in events you control.
- Retention: documents and voters older than `retention_days` (default 90) are hard-deleted by a daily cron, along with their R2 objects. Users also get "Delete this list" and "Delete all my data" buttons that cascade to R2.
- Backups: enable Neon point-in-time recovery (check the free plan's window) and take a weekly encrypted `pg_dump` to a separate R2 bucket. Test a restore once.

**Supply chain**
- Commit `bun.lock`; install with `bun install --frozen-lockfile`.
- Enable Dependabot or Renovate with security updates on; CI fails on `bun audit --audit-level=high`.
- Subscribe to Next.js, React, Clerk and Neon security notices. Patch within 48 hours of any critical advisory.

**Field-level encryption (P1, not in the 4-hour core)**
- Optionally encrypt `voter_no`, `dob`, `address`, `father`, `mother` with AES-256-GCM using a per-user key derived (HKDF) from a master key held only in Vercel env. Trade-off: no SQL search on those fields. Until then, protection is RLS + TLS + provider encryption at rest + short retention.

## 8. Performance spec

Targets: LCP under 2.5 s on a mid phone over 4G; initial JS under 150 KB gzip on the dashboard; p95 server action under 200 ms; voter table scrolls smoothly with 5,000 rows.

How:
- **Region:** Neon `aws-ap-southeast-1` (Singapore) and Vercel function region `sin1`; R2 location hint `apac`. Keep DB and functions in the same region.
- **Server components by default.** Client JS only for the crop/OCR screen, review table, slip preview and forms. Lazy-load `pdfjs-dist`, `tesseract.js` and TanStack Virtual with dynamic import so they never touch other pages.
- **Fonts:** `next/font` with Hind Siliguri (Bengali + Latin subsets, weights 400/500/600/700, `display: swap`). Self-hosted, so no Google Fonts request.
- **Database:** pooled connection string, indexes from section 6.2, keyset pagination for voters (`where serial_no > $last order by serial_no limit 100`), batch inserts (15 to 100 rows per call), select only needed columns. Run `EXPLAIN` on the voters list and documents list.
- **OCR throughput:** `min(4, navigator.hardwareConcurrency - 1)` Tesseract workers; reuse workers; save results per page so a reload resumes.
- **Cache static assets** (fonts, Tesseract data, pdf worker) with long `immutable` headers; never cache authenticated HTML or API data.
- **Print:** render slips in chunks of about 100 per print job for large wards.

## 9. Screens, routes and priorities

| Priority | Screen (design) | Route | Notes |
|---|---|---|---|
| P0 | লগইন | `/sign-in` | Clerk Google button only |
| P0 | ড্যাশবোর্ড | `/dashboard` | Counts from the user's own data |
| P0 | তালিকা আপলোড | `/documents/new` | Metadata form + R2 upload |
| P0 | ডকুমেন্ট | `/documents` | Search, filter, delete |
| P0 | ক্রপ ও OCR | `/documents/[id]/process` | Auto crop, progress, parse |
| P0 | OCR যাচাই | `/documents/[id]/review` | Edit table with source crop beside it |
| P0 | প্রার্থী সেটআপ | `/candidates` | Photo, symbol, texts |
| P0 | ফরম্যাট সেটআপ | `/formats` | Header/body/footer texts |
| P0 | স্লিপ ডিজাইন | `/designs` | Layouts + live preview |
| P0 | পিডিএফ তৈরি | `/export` | Filters + print to PDF |
| P0 | সেটিংস | `/settings` | Per-user settings (table `user_settings`) |
| P1 | কোম্পানি সেটআপ | `/company` | Table `company_profile` |
| P1 | প্রেস রিপোর্ট | `/press` | Summary per ward and a print-ready file; **confirm what the old app's press report contains** |
| P1 | ব্যবহারকারী | Clerk `UserProfile` | Replaced by Clerk; teams are phase 2 |
| P1 | Manual crop fix | inside `/process` | Only if auto-crop fails on a page |

API routes (only these): `/api/uploads/init`, `/api/uploads/complete`, `/api/webhooks/clerk`, `/api/cron/purge` (protected by the Vercel cron secret). Everything else is a Server Action.

Design tokens (from the canvas): ground `#F4F6F3`, ink `#16211C`, primary `#0F6B4F`, primary tint `#E3F1EA`, border `#D8E0DA`, warning bg `#FEF3E2`, radius 8 to 12 px, touch targets at least 44 px, focus rings visible, text contrast at least 4.5:1.

## 10. Automatic crop and OCR pipeline

Sample facts from your file `193862_com_66_male.pdf`: landscape A4, 6 pages, a cover page with the area details and totals, a blank page 2, then pages of **3 columns by 5 rows** of ruled boxes with a header block on top. The PDF text layer is scrambled (legacy Bangla font), so OCR is required.

1. **Render** each page with pdf.js at about 200 DPI onto an offscreen canvas.
2. **Skip** pages with no grid (cover, blank).
3. **Detect the grid (pure JS):** convert to grayscale, threshold (Otsu). Sum dark pixels per row and per column; peaks that span more than about 60 percent of the width/height are ruling lines. Cluster adjacent line pixels into single lines. The gaps between lines give boxes. The light diagonal watermark falls below the threshold and is ignored.
4. **Validate:** expect up to 15 boxes (3×5); last page may have fewer. If detection finds a count that is not a multiple of 3 on a full page, or box sizes vary by more than 15 percent, flag the page "needs manual fix" and fall back to OpenCV.js line detection (lazy-loaded) or the manual crop screen.
5. **Crop** each box with a 3 to 4 px inset (to drop borders), upscale 1.5 to 2x if small, boost contrast.
6. **Header OCR (once per document):** read the header block and cover page to prefill district, upazila, union, ward, post code, voter area name and number, and the **expected total** (66 in the sample).
7. **OCR each box** with Tesseract (`ben`; `ben+eng` option), page segmentation mode for a single block, in parallel workers.
8. **Parse** each box: label-based, with fuzzy label matching (edit distance 1). Labels: serial and "নাম", "ভোটার নং", "পিতা", "মাতা", "পেশা", "জন্ম তারিখ", "ঠিকানা". The address may wrap to two lines. Convert Bangla digits to ASCII for storage. Validate: serial is a number, voter number is 10 to 17 digits (13 in the sample, so make the length configurable), date is a real `dd/mm/yyyy`.
9. **Score and flag:** set `needs_review` when a label is missing, the voter number length is wrong, the date is invalid, Tesseract confidence is low, or the serial is not previous plus one.
10. **Reconcile:** compare the number of parsed voters with the expected total and list missing serials. Show "66 of 66 found" or exactly which serials are missing.
11. **Save** in batches of one page (15 rows) through a Zod-validated Server Action. Save `page_no` and `bbox` so the review screen can re-render the original crop from the PDF instead of storing images.

**Gate for this module:** on your sample PDF, all 66 voters are found, at least 90 percent of fields are correct before review, and every wrong field is flagged `needs_review` or fixable on the review screen. If accuracy is lower, tune thresholds and inset before building anything else on top.

## 11. Slips and PDF output

- Slip templates are HTML/CSS components (4 per page, 6 per page, portrait, landscape, no poster, handbill). The candidate photo, symbol and texts come from `candidates` and `slip_formats`; voter fields come from `voters`.
- Fonts: self-host Kalpurush or Hind Siliguri with `@font-face` and embed via the browser, so conjunct letters render correctly.
- Print CSS: `@page { size: A4; margin: 8mm }`, CSS grid for the layout, `break-inside: avoid` on each slip, no shadows or backgrounds that waste ink unless chosen.
- **Export** = filter voters (ward, area, gender, needs-review excluded by default), render slips, call `window.print()`; user chooses "Save as PDF". Write one `export_log` row.
- Serial numbers follow `user_settings.serial_mode`.
- Do not use jsPDF or pdf-lib to draw Bangla text (they break conjunct shaping). A later "one-click PDF" can rasterize each page from canvas and assemble with pdf-lib.
- Images in slips are loaded through short-lived presigned URLs; R2 CORS must allow GET from the app origin.

## 12. Project structure

```
app/
  (auth)/sign-in/[[...sign-in]]/page.tsx
  (app)/dashboard|documents|candidates|formats|designs|export|settings|company|press/
  api/uploads/init|complete/route.ts
  api/webhooks/clerk/route.ts
  api/cron/purge/route.ts
proxy.ts                 # Clerk + CSP nonce + headers (middleware.ts on Next 15)
lib/
  auth.ts                # requireUser()
  db/schema.ts           # Drizzle schema
  db/tenant.ts           # withUser(), the only raw-db importer
  r2.ts                  # presign put/get, head, delete
  ratelimit.ts
  validation/*.ts        # Zod schemas
  ocr/{render,detectGrid,crop,worker,parse,validate}.ts
  slips/{templates,layout,serial}.tsx
  text.ts                # NFC, digit conversion, sanitize
components/              # UI primitives matching the design tokens
public/{tessdata,pdfjs,fonts}/
db/migrations/           # SQL, including roles and RLS
tests/{unit,e2e,security}/
```

## 13. Four-hour build plan

### 13.1 Clock (aggressive path)

| Time | Block | Done when |
|---|---|---|
| 0:00 to 0:20 | **Accounts and keys.** Clerk (Google only, restrict sign-up), Neon (Singapore), R2 bucket (private) + scoped token, Upstash, Sentry, GitHub repo, Vercel Pro project. Save all keys into Vercel env | Every env var in section 14.2 exists |
| 0:20 to 0:50 | **Scaffold and security base.** `create-next-app`, install deps, pin patched Next.js, `proxy.ts` with Clerk and CSP, security headers, `images.unoptimized`, ESLint rules, `requireUser`, Drizzle schema, migration with roles + RLS, `withUser` | Signed-in user sees an empty dashboard; a SQL test proves user B cannot read user A rows; securityheaders scan is clean |
| 0:50 to 1:10 | **Shell and settings.** Layout, Hind Siliguri, nav from the design, `user_settings` and Settings screen, dashboard counts | Two test users have different saved settings |
| 1:10 to 1:35 | **Upload and documents.** init/complete routes, presigned PUT, magic-byte check, documents list, delete (row + R2) | Uploading a real PDF works; a fake `.pdf` is rejected; deleting removes the R2 object |
| 1:35 to 2:30 | **Crop + OCR + parse + save** (section 10) | Sample PDF: 66 of 66 found, gate in section 10 met |
| 2:30 to 2:50 | **Review screen.** Virtualized table, inline edit, source crop beside row, filter needs-review, confirm | Edits persist; flagged rows are easy to find |
| 2:50 to 3:20 | **Candidate, format, slip designs, export.** Photo upload with re-encode, live preview, 4-per-page and 6-per-page, print to PDF | A correct Bangla PDF prints for the sample ward |
| 3:20 to 3:40 | **Security gate.** Run everything in section 15; fix failures | All tests pass |
| 3:40 to 3:55 | **Production deploy.** Clerk production instance, domain, env, migrate, cron, webhook, smoke test | Section 14.4 checklist is green |
| 3:55 to 4:00 | Buffer | |

Rules for the clock: if a block overruns by more than 10 minutes, stop and use the cut list. Never trade a security item for time.

### 13.2 Pre-flight (do before starting the clock if you can)
Create all accounts and verify your email domain and billing for Vercel Pro and Clerk. Pull the sample PDF, candidate photo and symbol image onto your machine. Decide your domain name.

### 13.3 Cut list (drop in this order if behind)
1. Press report, company screen, handbill and extra layouts.
2. Export history, audit log screens (keep writing to `audit_log`).
3. Manual crop fix screen (fall back to re-run with a different sensitivity).
4. 6-per-page layout (keep 4-per-page).
5. Dashboard polish.

**Never cut:** RLS, `requireUser`, upload checks, headers/CSP, rate limits, the review screen, the section 15 gate.

## 14. Deployment runbook

### 14.1 One-time setup
1. **Neon:** create project in Singapore; create `app_user`; run migrations with the owner role from your machine; copy the **pooled** connection string for `app_user` into Vercel as `DATABASE_URL`.
2. **R2:** create a private bucket; create an API token limited to that bucket (Object Read and Write); apply CORS:
   ```json
   [{"AllowedOrigins":["https://YOUR-DOMAIN"],
     "AllowedMethods":["GET","PUT"],
     "AllowedHeaders":["content-type"],
     "ExposeHeaders":["ETag"],
     "MaxAgeSeconds":600}]
   ```
   Add a lifecycle rule to abort incomplete multipart uploads and expire `tmp/` after 1 day.
3. **Clerk:** production instance, your domain, Google OAuth with your own Google credentials, restrict sign-up, add the webhook `https://YOUR-DOMAIN/api/webhooks/clerk`.
4. **Vercel:** Pro plan, region `sin1`, add all env vars (Production and Preview separately), enable the cron for `/api/cron/purge` (daily) with a secret header.
5. **GitHub:** protected `main`, required CI (typecheck, lint, tests, `bun audit --audit-level=high`, gitleaks), Dependabot on.

### 14.2 Environment variables (names only; never commit values)
`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET`, `DATABASE_URL` (app_user, pooled), `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `SENTRY_DSN`, `APP_ORIGIN`, `CRON_SECRET`, `IP_HASH_SALT`.
Local only (never in Vercel): `DATABASE_URL_MIGRATE` (owner role).

### 14.3 Deploy steps
1. Merge to `main`; Vercel builds with `bun install --frozen-lockfile`.
2. Run migrations from your machine against production using the owner role.
3. Open the production URL; sign in with an allowlisted Google account.

### 14.4 Smoke test (must be green)
Sign in and out; save settings; upload the sample PDF; process it (66 of 66); edit one voter; create a candidate with a photo; export a PDF with correct Bangla; delete the list and confirm the R2 object is gone; sign in as a **second** user and confirm none of the first user's data is visible anywhere.

## 15. Pre-launch security gate (all must pass)

| # | Test | Pass condition |
|---|---|---|
| 1 | Open every route and API signed out | Redirect or 401, no data |
| 2 | User B opens user A's document, voter, candidate, format, export by id (UI, Server Action, API) | 404 every time |
| 3 | SQL as `app_user` with `app.user_id` = B: select A's rows; insert a row with `owner_id` = A; run with `app.user_id` unset | 0 rows; insert fails; 0 rows |
| 4 | Insert a voter pointing at another user's `document_id` | Foreign key error |
| 5 | Presign with wrong type, size over limit, extra fields | Rejected by Zod |
| 6 | Upload a text file named `.pdf`, an SVG, a polyglot image | Rejected after the magic-byte check; object deleted |
| 7 | Request a presigned URL for another user's key | Not possible: keys come from the database under `withUser` |
| 8 | Store `<img src=x onerror=alert(1)>` in name, address, slogan, candidate name | Shown as text in UI, preview, print, PDF; no script runs |
| 9 | Scan headers (securityheaders.com or equivalent) | A or better; CSP has no `unsafe-inline` for scripts, no `unsafe-eval` |
| 10 | Exceed each rate limit | 429, no detail |
| 11 | Send the Clerk webhook with a bad signature | 400, nothing changes |
| 12 | Trigger errors | No stack traces or internal names in responses |
| 13 | `bun audit --audit-level=high`; confirm Next.js and React versions against the advisories page | Zero high/critical; patched versions |
| 14 | gitleaks on the full history | No secrets |
| 15 | R2: open a stored object URL without a signature; call R2 from another origin | Denied; CORS blocks |
| 16 | Delete a list and "delete all my data" | Rows and R2 objects are gone |
| 17 | Sign out then reuse the old session in another tab | Session invalid |
| 18 | OWASP ZAP baseline scan against staging | No high alerts |

Automate 2, 3, 4, 5 and 8 in Playwright/Vitest and run them in CI on every pull request.

## 16. After launch
- Week 1: check Sentry, rate-limit hits, slow queries. Weekly: dependency PRs; patch critical advisories within 48 hours.
- Do a restore drill from backup once.
- Commission an independent security review before onboarding other customers or loading large real voter lists.
- Phase 2: teams (Clerk organizations with `owner_id` replaced by a workspace id and RLS rewritten), field-level encryption, one-click PDF, billing, press report details.

## 17. Open questions (defaults in section 2)

1. Hosting: Vercel Pro, Cloudflare Workers (OpenNext), or your own VPS with Docker?
2. Postgres provider: Neon, Supabase, or another?
3. Access: invite-only single-owner accounts, open sign-up, or teams with operators?
4. Data retention: is 90 days right, or should lists stay until the user deletes them?
5. Is this for your own use or will you sell it to other press/campaign owners? (affects plan, terms of service, legal review)
6. Which slip layouts must exist at launch? (default: 4-per-page and 6-per-page)
7. Is browser print-to-PDF acceptable for v1, or do you need one-click PDF download?
8. What exactly does the old "Press Report" produce?
9. Domain name for production?
10. Do you need an English UI toggle?
