-- 0005: candidate photo / symbol uploads (spec §7 "File upload").
-- An image upload is a `pending` row here until /api/uploads/complete checks the
-- stored bytes; only then is its key copied onto the candidate and the row removed.
-- The key never leaves the server.

alter table candidates add constraint candidates_id_owner unique (id, owner_id);

create table image_uploads (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  candidate_id uuid not null,
  kind text not null check (kind in ('photo', 'symbol')),
  content_type text not null check (content_type in ('image/jpeg', 'image/webp')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  r2_key text not null unique,
  created_at timestamptz not null default now(),
  foreign key (candidate_id, owner_id) references candidates (id, owner_id) on delete cascade
);
create index image_uploads_owner_created on image_uploads (owner_id, created_at);

alter table image_uploads enable row level security;
alter table image_uploads force row level security;
create policy tenant_isolation on image_uploads
  using (owner_id = current_setting('app.user_id', true))
  with check (owner_id = current_setting('app.user_id', true));
grant select, insert, delete on image_uploads to app_user;
