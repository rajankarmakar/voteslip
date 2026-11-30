-- 0001_init: core schema, app role, row-level security (PROJECT_SPEC.md §6)
-- Run ONLY with the owner/migration role (DATABASE_URL_MIGRATE).

-- ---------------------------------------------------------------- roles
do $$
begin
  if not exists (select from pg_roles where rolname = 'app_user') then
    -- Password is set separately (bun run db:app-user), never committed.
    create role app_user login nosuperuser nobypassrls nocreatedb nocreaterole;
  end if;
end $$;
alter role app_user set statement_timeout = '15s';
alter role app_user set idle_in_transaction_session_timeout = '30s';
grant usage on schema public to app_user;
revoke create on schema public from app_user;

-- ---------------------------------------------------------------- types
create type gender as enum ('male', 'female');
create type doc_status as enum ('pending', 'uploaded', 'processing', 'ocr_done', 'reviewed');

-- ---------------------------------------------------------------- tenant tables
create table user_settings (
  owner_id text primary key,
  serial_mode text not null default 'list_order'
    check (serial_mode in ('list_order', 'restart_1', 'custom_start')),
  serial_start int not null default 1 check (serial_start between 1 and 999999),
  digits text not null default 'bn' check (digits in ('bn', 'en')),
  paper text not null default 'A4' check (paper in ('A4', 'A3')),
  default_layout text not null default 'four_per_page'
    check (default_layout in ('four_per_page', 'six_per_page', 'portrait', 'landscape', 'no_poster')),
  ocr_lang text not null default 'ben' check (ocr_lang in ('ben', 'ben+eng')),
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
  election_type text check (char_length(election_type) <= 60),
  division_id int, district_id int, upazila_id int, union_id int,
  ward_no int check (ward_no between 1 and 99),
  area_name text check (char_length(area_name) <= 120),
  area_no text check (char_length(area_no) <= 20),
  gender gender not null,
  r2_key text not null unique,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  page_count int check (page_count between 1 and 2000),
  expected_count int check (expected_count between 0 and 100000),
  status doc_status not null default 'pending',
  created_at timestamptz not null default now(),
  unique (id, owner_id)
);
create index voter_documents_owner_created on voter_documents (owner_id, created_at desc);

create table voters (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  document_id uuid not null,
  serial_no int not null check (serial_no > 0),
  name text not null check (char_length(name) <= 150),
  voter_no text not null check (voter_no ~ '^[0-9]{10,17}$'),
  father text check (char_length(father) <= 150),
  mother text check (char_length(mother) <= 150),
  profession text check (char_length(profession) <= 100),
  dob date,
  address text check (char_length(address) <= 400),
  page_no int not null check (page_no > 0),
  bbox jsonb not null,
  ocr_confidence real,
  needs_review boolean not null default false,
  reviewed boolean not null default false,
  unique (document_id, serial_no),
  -- composite FK: a voter can never point at another tenant's document (spec §7 layer 4)
  foreign key (document_id, owner_id) references voter_documents (id, owner_id) on delete cascade
);
create index voters_owner_doc_serial on voters (owner_id, document_id, serial_no);
create index voters_owner_review on voters (owner_id, needs_review) where needs_review;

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
create index candidates_owner on candidates (owner_id);

create table slip_formats (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  name text not null check (char_length(name) <= 80),
  header1 text check (char_length(header1) <= 200),
  header2 text check (char_length(header2) <= 200),
  body1 text check (char_length(body1) <= 300),
  body2 text check (char_length(body2) <= 300),
  body3 text check (char_length(body3) <= 300),
  footer1 text check (char_length(footer1) <= 200),
  footer2 text check (char_length(footer2) <= 200),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index slip_formats_owner on slip_formats (owner_id);

create table export_log (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  filters jsonb not null,
  layout text not null,
  voter_count int not null check (voter_count >= 0),
  created_at timestamptz not null default now()
);
create index export_log_owner on export_log (owner_id, created_at desc);

create table audit_log (
  id bigint generated always as identity primary key,
  owner_id text not null,
  action text not null check (char_length(action) <= 60),
  entity text check (char_length(entity) <= 60),
  entity_id text check (char_length(entity_id) <= 100),
  ip_hash text,                       -- salted hash, never the raw IP
  at timestamptz not null default now()
);
create index audit_log_owner on audit_log (owner_id, at desc);

-- ---------------------------------------------------------------- row-level security
do $$
declare t text;
begin
  foreach t in array array['user_settings', 'company_profile', 'voter_documents', 'voters',
                            'candidates', 'slip_formats', 'export_log', 'audit_log']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    -- app.user_id unset => current_setting(..., true) is null => no rows match (safe default)
    execute format($p$create policy tenant_isolation on %I
      using (owner_id = current_setting('app.user_id', true))
      with check (owner_id = current_setting('app.user_id', true))$p$, t);
    execute format('grant select, insert, update, delete on %I to app_user', t);
  end loop;
end $$;

-- audit log is append-only for the app
revoke update, delete on audit_log from app_user;

-- ---------------------------------------------------------------- global reference data (read-only, no RLS)
create table geo_division (id int primary key, name_bn text not null, name_en text);
create table geo_district (id int primary key, division_id int not null references geo_division, name_bn text not null, name_en text);
create table geo_upazila (id int primary key, district_id int not null references geo_district, name_bn text not null, name_en text);
create table geo_union (id int primary key, upazila_id int not null references geo_upazila, name_bn text not null, name_en text);
create index geo_district_division on geo_district (division_id);
create index geo_upazila_district on geo_upazila (district_id);
create index geo_union_upazila on geo_union (upazila_id);
grant select on geo_division, geo_district, geo_upazila, geo_union to app_user;
