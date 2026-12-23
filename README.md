# ভোটার স্লিপ জেনারেটর (Voter Slip Generator)

Multi-tenant Next.js app: upload voter-list PDFs, find each voter box in the browser, download printable voter slips.

- Spec: [PROJECT_SPEC.md](PROJECT_SPEC.md)
- Build plan: [docs/PLAN.md](docs/PLAN.md)
- Super admin, plans and the daily job: [docs/ADMIN.md](docs/ADMIN.md)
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

**Local (Docker, no accounts needed):**

```bash
bun run setup   # Postgres :5434, S3 storage :9100 (R2 stand-in), Redis REST :8079 (Upstash stand-in)
                # migrates dev + test DBs, creates buckets, fills .env.local
bun test        # unit + RLS + upload + rate-limit tests
bun run down    # stop the containers
```

**Hosted Postgres (any provider, later):** put the owner URL in `DATABASE_URL_MIGRATE`, run
`bun run db:migrate`, then `bun run db:app-user` and paste the printed URL as `DATABASE_URL`.

The app only ever touches data through `withUser()` in `lib/db/tenant.ts`.

## Storage and rate limits (production)

- **Cloudflare R2:** private bucket, API token scoped to that bucket (Object Read & Write), set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` and leave `R2_ENDPOINT` empty. CORS: `GET, PUT` from your app origin only, header `content-type` (spec §14.1).
- **Railway Bucket** (instead of R2): in the web service add `BUCKET`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`, `ENDPOINT`, `REGION` as references to the Bucket (`${{Bucket.BUCKET}}` …). `bun start` sets the CORS rule itself.
- **Upstash Redis:** set `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`. Rate limits fail closed if missing.

**Super admin:** set `SUPER_ADMIN_EMAIL` (in `.env.local`, or as a Railway variable) and run `bun run admin:seed`; the launcher also runs it at boot. See [docs/ADMIN.md](docs/ADMIN.md).

Checks: `bun run check` (typecheck + lint + build), `bun test`, `bun run audit`.
