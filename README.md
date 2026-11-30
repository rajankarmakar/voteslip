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

## Database

Two connection strings, two roles:

| Variable | Role | Used by |
|---|---|---|
| `DATABASE_URL` | `app_user` (cannot bypass row-level security) | the running app |
| `DATABASE_URL_MIGRATE` | owner/admin | `bun run db:migrate` only, never deployed |

**Local (Docker, no account needed):**

```bash
bun run db:setup   # starts Postgres on 127.0.0.1:5434, migrates dev + test DBs, fills .env.local
bun test           # includes the RLS isolation tests
bun run db:down    # stop the container
```

**Hosted Postgres (any provider, later):** put the owner URL in `DATABASE_URL_MIGRATE`, run
`bun run db:migrate`, then `bun run db:app-user` and paste the printed URL as `DATABASE_URL`.

The app only ever touches data through `withUser()` in `lib/db/tenant.ts`.

Checks: `bun run check` (typecheck + lint + build), `bun test`, `bun run audit`.
