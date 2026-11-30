# ভোটার স্লিপ জেনারেটর (Voter Slip Generator)

Multi-tenant Next.js app: upload voter-list PDFs, auto-crop + OCR in the browser, review, print voter slips.

- Spec: [PROJECT_SPEC.md](PROJECT_SPEC.md)
- Build plan: [docs/PLAN.md](docs/PLAN.md)
- UI designs: [design/screens/](design/screens/) (open any file in a browser; `design/ui-screens.html` is the full canvas)

## Develop

```bash
bun install --frozen-lockfile
cp .env.example .env.local   # fill in keys
bun dev
```

## Database (Neon)

1. Put the **owner** connection string in `.env.local` as `DATABASE_URL_MIGRATE` (local only, never in Vercel).
2. `bun run db:migrate` — creates tables, the `app_user` role (NOBYPASSRLS) and row-level security.
3. `bun run db:app-user` — sets a random `app_user` password and prints the pooled `DATABASE_URL` to paste into `.env.local`.

The app only ever connects as `app_user`, and only through `withUser()` in `lib/db/tenant.ts`.

RLS tests run against a throwaway database: `TEST_DATABASE_URL_MIGRATE=postgres://owner@localhost/voteslip_test bun test`.

Checks: `bun run check` (typecheck + lint + build), `bun test`, `bun run audit`.
