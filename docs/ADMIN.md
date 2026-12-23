# Super admin and subscriptions

How the paid plans work, how to set the one super admin, and what the admin can and cannot see.

## Plans

| Plan | What the user gets |
|---|---|
| Free | `free_pdfs_per_month` PDFs a calendar month (default 3; Bangladesh time, resets on the 1st) |
| 6 months / 12 months | Unlimited PDFs from the day the admin activates it, to the same date 6 or 12 months later |

- **One PDF = one list generated.** Downloading again does not count, and neither does a PDF reused unchanged or a retry after a failure. Making it again after editing the list counts.
- **Payment is offline** (bKash, cash or bank). The user pays, the admin checks it and activates the plan. Nothing in the app takes money.
- **Renewing early** starts the new period when the current one ends, so no paid days are lost.
- **Expired or cancelled:** the user is back on the free plan at once. Nothing is deleted.
- **Suspended:** the user can sign in and see their lists, but cannot make PDFs. Nothing is deleted.
- **The limit is checked on the server** when a PDF is requested, in the same transaction that records the use (`lib/data/slips.ts`), so it cannot be bypassed from the browser. A blocked user can still save the list.

The rules are in `lib/billing/plan.ts`, with a unit test for each case.

## Setting the super admin

There is exactly one super admin. It is a normal Clerk account (Google sign-in) whose Clerk id is stored in the `super_admin` table. That table allows one row, and only the owner database role can touch it. **No admin is ever made through the web app, and there is no admin password of ours.**

1. Sign in to the app once with the Google account that should be admin, so the account exists in Clerk.
2. Turn on 2-step verification for that Google account. Whoever controls it controls the admin pages.
3. Run the seed:

**Locally:** put the email in `.env.local` (git ignores it) and run

```bash
bun run admin:seed
# or, without touching .env.local:
bun run admin:seed --email <the admin's email>
```

It needs `DATABASE_URL_MIGRATE` and `CLERK_SECRET_KEY` from `.env.local`.

**Production (Railway):** add the variable `SUPER_ADMIN_EMAIL` to the web service and redeploy. The launcher (`scripts/start.ts`) runs the same seed at every boot. A failed seed is logged and does not stop the app.

The seed finds the Clerk account by a **verified** email address, and refuses if none or more than one account matches. It prints only `super admin: set`, `replaced` or `unchanged`, never the email or the id.

**To change the admin,** seed a different email. It replaces the old one. **To remove the admin,** delete the row with the owner role: `delete from super_admin;`.

**Never commit an admin email.** The repo is public. The email lives only in `.env.local` or in Railway's variables, and tests use `example.com`.

## The admin pages (`/admin`)

Anyone who is not the super admin gets a plain 404 on every `/admin` page, so the area cannot be found. The check is `is_super_admin()` in the database (migration 0021), read through the same `app.user_id` that row-level security uses.

| Page | What it does |
|---|---|
| Overview | Users, active plans, ending in 7 days, expired, suspended, this month's revenue and PDFs, recent activity |
| Users | Search by name, email or phone; filter by status |
| One user | Activate or renew (plan, method, amount, optional reference, note), cancel, suspend or unsuspend, payments, PDF counts, the account timeline |
| Settings | 6- and 12-month prices, bKash number, contact phone, payment note (all shown on the user's Upgrade page) |
| Activity | Every admin action and settings change, with filters |

Every admin action writes a row in the activity log and an entry in the user's timeline, in the same transaction.

**The admin never sees voter data.** The database gives the admin role no access to voter lists, voters, files or slip jobs. Names and phone numbers come only through `admin_profiles()` (migration 0022). Emails are read from Clerk when needed and are never stored.

## The user's side

- **Dashboard and sidebar:** the plan, the PDFs left this month or the days left, and a red, orange or grey notice when something needs doing.
- **`/upgrade`:** prices, the bKash number, and the user's own phone number to put in the bKash reference.
- **Settings › সাবস্ক্রিপশন:** the plan's dates and the account timeline.

## The daily job

Once a day the launcher calls `/api/cron/purge` (bearer `CRON_SECRET`). One replica claims each day's run. The call does two independent things:

1. **Retention purge:** expired voter lists and unused files.
2. **`plan_daily(now)`** (migration 0024): it writes timeline entries for:
   - the **7-day reminder**, when a paid run ends in 2 to 7 days
   - the **1-day reminder**, when it ends tomorrow or today
   - **expired**, once it has ended

   Each entry is written once per period, so a second run adds nothing. A renewed or cancelled period gets none. The job changes no state: the plan rules already treat an ended period as over.

`bun dev` does not run the job. To run it locally:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/purge
```

This also runs the retention purge on the dev database.

## Tables (migrations 0021–0024)

| Table | Holds | Who writes it |
|---|---|---|
| `super_admin` | The one admin's Clerk id | The seed only (owner role) |
| `subscriptions` | One row per paid period, kept as payment history | The admin |
| `account_status` | Suspension and its reason | The admin |
| `pdf_usage` | One row per PDF that counts | The user's own PDF request |
| `account_events` | The timeline | The admin and the daily job |
| `app_settings` | Prices, numbers, free limit | The admin |
| `app_settings_history` | Each change to `app_settings` | The admin |

Users can read only their own rows. Row-level security is forced on every table.
