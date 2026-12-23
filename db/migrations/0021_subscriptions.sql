-- 0021: subscriptions and the one super admin.
--
-- A user is on the FREE plan (a few PDFs a calendar month) unless they hold a paid period:
-- 6 or 12 months, activated by the super admin after an offline payment (cash, bKash or bank
-- transfer). Expired and cancelled periods simply stop counting; nothing flips at expiry.
-- A suspended account can sign in and see its lists but cannot make PDFs.
--
-- The super admin is exactly one Clerk account, set ONLY by scripts/admin-seed.ts as the owner
-- role: the app can never create, change or even read that table. The app asks
-- is_super_admin(), which checks the transaction's app.user_id, the same identity RLS already
-- trusts. Admin reach is granted table by table below; the voter tables (voter_documents,
-- voters, files, slip jobs) get none, so the admin can never see a voter list.
--
-- Nothing here names a real account: the admin is chosen when the seed runs.

-- ---------------------------------------------------------------------------------- super admin

create table super_admin (
  -- one row at most: the key can only ever be true
  singleton boolean primary key default true check (singleton),
  user_id text not null check (char_length(user_id) between 1 and 128),
  set_at timestamptz not null default now()
);
alter table super_admin enable row level security;
alter table super_admin force row level security;
-- only the owner role (migrations, the seed, the function below) reaches it; app_user has no grant
create policy owner_only on super_admin to current_user using (true) with check (true);

create function is_super_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from super_admin where user_id = current_setting('app.user_id', true))
$$;
revoke all on function is_super_admin() from public;
grant execute on function is_super_admin() to app_user;

-- ---------------------------------------------------------------------------------- subscriptions

-- One row per paid period. A renewal is a new row that starts when the current one ends.
-- Cancelling stamps cancelled_at; rows are never deleted (they are the payment history).
create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null check (char_length(owner_id) between 1 and 128),
  plan text not null check (plan in ('6m', '12m')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  amount_bdt integer not null check (amount_bdt between 0 and 1000000),
  method text not null check (method in ('cash', 'bkash', 'bank')),
  -- bKash TrxID, bank reference or receipt number: optional
  reference text check (char_length(reference) between 1 and 64),
  note text check (char_length(note) between 1 and 300),
  created_by text not null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by text,
  check (ends_at > starts_at),
  check ((cancelled_at is null) = (cancelled_by is null))
);
create index subscriptions_owner_end on subscriptions (owner_id, ends_at desc);
-- the overview's "ending soon" and revenue figures
create index subscriptions_end on subscriptions (ends_at) where cancelled_at is null;
create index subscriptions_created on subscriptions (created_at);

-- ---------------------------------------------------------------------------------- account status

-- Absent row = active. Only the admin writes it; the user can read their own (to see why).
create table account_status (
  owner_id text primary key check (char_length(owner_id) between 1 and 128),
  suspended boolean not null default false,
  reason text check (char_length(reason) between 1 and 300),
  updated_at timestamptz not null default now(),
  updated_by text not null
);

-- ---------------------------------------------------------------------------------- PDF usage

-- One row per PDF that counts against the free plan's monthly limit: a list generated (asked
-- for and not reused). Written by the user's own request; no update or delete, so a count
-- never goes down. No foreign key: deleting the list keeps the count.
create table pdf_usage (
  id bigint generated always as identity primary key,
  owner_id text not null check (char_length(owner_id) between 1 and 128),
  document_id uuid not null,
  at timestamptz not null default now()
);
create index pdf_usage_owner_at on pdf_usage (owner_id, at);
create index pdf_usage_at on pdf_usage (at);

-- ---------------------------------------------------------------------------------- timeline

-- The user's account timeline (and the admin's view of it). Admin actions are written by the
-- admin's own requests; reminders and expiries by the daily job (a later migration adds it).
create table account_events (
  id bigint generated always as identity primary key,
  owner_id text not null check (char_length(owner_id) between 1 and 128),
  kind text not null check (kind in (
    'joined', 'activated', 'renewed', 'cancelled', 'expired',
    'reminder_7d', 'reminder_1d', 'suspended', 'unsuspended')),
  at timestamptz not null default now(),
  subscription_id uuid references subscriptions (id),
  -- small display facts (plan, method, dates, reason); never voter data
  detail jsonb not null default '{}'
    check (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 2048),
  -- the admin who did it; null = the system
  created_by text
);
create index account_events_owner_at on account_events (owner_id, at desc);
-- the daily job writes each reminder or expiry once per period
create unique index account_events_once on account_events (subscription_id, kind)
  where kind in ('reminder_7d', 'reminder_1d', 'expired');

-- ---------------------------------------------------------------------------------- app settings

-- One row: what the Upgrade page shows. Prices and numbers start empty (null = not set yet).
create table app_settings (
  singleton boolean primary key default true check (singleton),
  price_6m_bdt integer check (price_6m_bdt between 0 and 1000000),
  price_12m_bdt integer check (price_12m_bdt between 0 and 1000000),
  bkash_number text check (bkash_number ~ '^01[3-9][0-9]{8}$'),
  contact_phone text check (contact_phone ~ '^\+?[0-9]{6,15}$'),
  payment_note text check (char_length(payment_note) <= 500),
  free_pdfs_per_month integer not null default 3 check (free_pdfs_per_month between 0 and 100),
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into app_settings default values;

-- ---------------------------------------------------------------------------------- access

-- RLS on every table; FORCE so the owner role is held to the policies too (it gets its own).
do $$
declare t text;
begin
  foreach t in array array['subscriptions', 'account_status', 'pdf_usage', 'account_events', 'app_settings']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy owner_all on %I to current_user using (true) with check (true)', t);
  end loop;
end $$;

-- the user reads their own rows; the admin reads everyone's
create policy own_or_admin_read on subscriptions for select to app_user
  using (owner_id = current_setting('app.user_id', true) or is_super_admin());
create policy own_or_admin_read on account_status for select to app_user
  using (owner_id = current_setting('app.user_id', true) or is_super_admin());
create policy own_or_admin_read on pdf_usage for select to app_user
  using (owner_id = current_setting('app.user_id', true) or is_super_admin());
create policy own_or_admin_read on account_events for select to app_user
  using (owner_id = current_setting('app.user_id', true) or is_super_admin());
-- prices and payment numbers: every signed-in user sees them on the Upgrade page
-- (a pooled connection reports an unset app.user_id as '' once any transaction has set it)
create policy signed_in_read on app_settings for select to app_user
  using (coalesce(current_setting('app.user_id', true), '') <> '');

-- only the admin writes plans, status, timeline entries and settings, and signs them as itself
create policy admin_insert on subscriptions for insert to app_user
  with check (is_super_admin() and created_by = current_setting('app.user_id', true));
create policy admin_cancel on subscriptions for update to app_user
  using (is_super_admin())
  with check (is_super_admin() and cancelled_by = current_setting('app.user_id', true));
create policy admin_insert on account_status for insert to app_user
  with check (is_super_admin() and updated_by = current_setting('app.user_id', true));
create policy admin_update on account_status for update to app_user
  using (is_super_admin())
  with check (is_super_admin() and updated_by = current_setting('app.user_id', true));
create policy admin_insert on account_events for insert to app_user
  with check (is_super_admin() and created_by = current_setting('app.user_id', true));
create policy admin_update on app_settings for update to app_user
  using (is_super_admin())
  with check (is_super_admin() and updated_by = current_setting('app.user_id', true));

-- a user records their own PDF use, and only their own
create policy own_insert on pdf_usage for insert to app_user
  with check (owner_id = current_setting('app.user_id', true));

grant select, insert on subscriptions to app_user;
grant update (cancelled_at, cancelled_by) on subscriptions to app_user;
grant select, insert on account_status to app_user;
grant update (suspended, reason, updated_at, updated_by) on account_status to app_user;
grant select, insert on pdf_usage to app_user;
grant select, insert on account_events to app_user;
grant select on app_settings to app_user;
grant update (price_6m_bdt, price_12m_bdt, bkash_number, contact_phone, payment_note,
              free_pdfs_per_month, updated_at, updated_by) on app_settings to app_user;
