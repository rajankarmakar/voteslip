-- 0016: the file gallery. Every stored voter-list PDF and poster image is one `files` row,
-- stored once. A list points at its PDF (file_id) and its poster (poster_file_id); many lists
-- may share one file. Uploading the same bytes again reuses the stored file (sha256, computed
-- by the server from what actually landed, never the browser's claim).
--
-- A file is `pending` from upload init until /api/uploads/complete has checked the stored
-- bytes; only `ready` files can be used. The storage key never leaves the server.
--
-- Deleting a list keeps its files. Cleanup (purge_due) removes a file once no list uses it
-- and it has not been used for the owner's retention period, and pending files after 1 hour.

create table files (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  kind text not null check (kind in ('pdf', 'image')),
  status text not null default 'pending' check (status in ('pending', 'ready')),
  r2_key text not null unique,
  content_type text not null check (
    (kind = 'pdf' and content_type = 'application/pdf') or (kind = 'image' and content_type = 'image/jpeg')),
  -- null only for posters moved in from 0013, whose size was never stored
  size_bytes bigint check (size_bytes > 0 and size_bytes <= 26214400),
  -- server-computed on complete; null while pending (and for files moved in below)
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  -- display only
  file_name text check (char_length(file_name) <= 200),
  created_at timestamptz not null default now(),
  -- bumped whenever a list starts using the file: retention counts from here
  last_used_at timestamptz not null default now(),
  constraint files_id_owner unique (id, owner_id)
);
-- one stored copy per content: a second upload of the same bytes is folded into the first
create unique index files_owner_content on files (owner_id, kind, sha256) where status = 'ready';
-- the gallery: newest-used first
create index files_owner_kind_used on files (owner_id, kind, last_used_at desc);
-- cleanup of abandoned uploads
create index files_pending on files (created_at) where status = 'pending';

alter table files enable row level security;
alter table files force row level security;
create policy tenant_isolation on files
  using (owner_id = current_setting('app.user_id', true))
  with check (owner_id = current_setting('app.user_id', true));
-- the cleanup functions below run as the owner role (forced RLS applies to it too)
create policy purge_owner on files to current_user using (true) with check (true);
grant select, insert, delete on files to app_user;
-- the key, owner, kind and type are fixed at insert
grant update (status, sha256, size_bytes, last_used_at) on files to app_user;

-- ---------------------------------------------------------------------------------- move in

-- Each list's PDF becomes a file (same key, so nothing moves in storage). Lists still
-- `pending` were abandoned uploads: their objects become pending files (cleaned up within the
-- hour) and the list rows go.
insert into files (owner_id, kind, status, r2_key, content_type, size_bytes, file_name, created_at, last_used_at)
select owner_id, 'pdf', case when status = 'pending' then 'pending' else 'ready' end,
       r2_key, 'application/pdf', size_bytes, file_name, created_at, created_at
from voter_documents;

-- Each poster becomes an image file.
insert into files (owner_id, kind, status, r2_key, content_type, file_name, created_at, last_used_at)
select owner_id, 'image', 'ready', poster_key, 'image/jpeg', null, created_at, now()
from voter_documents where poster_key is not null;

delete from voter_documents where status = 'pending';

alter table voter_documents add column file_id uuid, add column poster_file_id uuid;
update voter_documents d set file_id = f.id from files f where f.r2_key = d.r2_key;
update voter_documents d set poster_file_id = f.id from files f where f.r2_key = d.poster_key;

alter table voter_documents
  alter column file_id set not null,
  -- a PDF still used by a list cannot be deleted (the gallery asks first)
  add constraint voter_documents_file
    foreign key (file_id, owner_id) references files (id, owner_id) on delete restrict,
  -- deleting a poster image takes it off its lists
  add constraint voter_documents_poster_file
    foreign key (poster_file_id, owner_id) references files (id, owner_id) on delete set null (poster_file_id);
create index voter_documents_file on voter_documents (file_id);
create index voter_documents_poster_file on voter_documents (poster_file_id) where poster_file_id is not null;

-- The QR page reads the poster through the file now (dropped below with poster_key).
drop function poster_for_code(text);

alter table voter_documents
  drop column r2_key,
  drop column size_bytes,
  drop column sha256,
  drop column poster_key;

-- Pending poster uploads are pending files now.
drop table image_uploads;

-- ---------------------------------------------------------------------------------- QR page

-- Same contract as 0013: one exact code → that list's poster key (or null), nothing else.
create function poster_for_code(p_code text)
returns table (poster_key text)
language sql stable security definer set search_path = public, pg_temp as $$
  select f.r2_key from voter_documents d
  left join files f on f.id = d.poster_file_id and f.owner_id = d.owner_id and f.status = 'ready'
  where p_code ~ '^[0-9a-f]{16}$' and d.qr_code = p_code and d.status <> 'pending'
$$;
revoke all on function poster_for_code(text) from public;
grant execute on function poster_for_code(text) to app_user;

-- ---------------------------------------------------------------------------------- cleanup

-- A file is due once it is pending for over an hour, or no list uses it and it has not been
-- used for the owner's retention period (default 90 days, as lists).
create function file_is_due(f files) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select (f.status = 'pending' and f.created_at < now() - interval '1 hour')
      or (f.status = 'ready'
          and f.last_used_at < now() - make_interval(days => coalesce(
                (select s.retention_days from user_settings s where s.owner_id = f.owner_id), 90))
          and not exists (select 1 from voter_documents d where d.file_id = f.id or d.poster_file_id = f.id))
$$;

-- Lists ('document': rows only, their files stay in the gallery) and their slip folders
-- ('slips') as before; 'file' rows are due files. Lists are listed but files are deleted by
-- purge_delete first and only then removed from storage, so a file reused meanwhile stays.
drop function purge_due(int);
create function purge_due(max_rows int)
returns table (kind text, id uuid, r2_key text)
language sql stable security definer set search_path = public, pg_temp as $$
  (select 'document', d.id, null::text from voter_documents d
    where purge_is_due(d) order by d.created_at limit least(max_rows, 1000))
  union all
  (select 'slips', d.id, 'u/' || d.owner_id || '/slips/' || d.id || '/' from voter_documents d
    where d.status <> 'pending' and purge_is_due(d) order by d.created_at limit least(max_rows, 1000))
  union all
  (select 'file', f.id, null::text from files f
    where file_is_due(f) order by f.created_at limit least(max_rows, 1000))
$$;

-- Deletes the given lists and files that are (still) due; returns the storage keys of the
-- files it deleted, for the caller to remove from storage.
drop function purge_delete(uuid[], uuid[]);
create function purge_delete(document_ids uuid[], file_ids uuid[])
returns table (r2_key text)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  delete from voter_documents d where d.id = any(document_ids) and purge_is_due(d); -- voters, jobs cascade
  return query
    delete from files f where f.id = any(file_ids) and file_is_due(f) returning f.r2_key;
end $$;

revoke all on function file_is_due(files), purge_due(int), purge_delete(uuid[], uuid[]) from public;
grant execute on function purge_due(int), purge_delete(uuid[], uuid[]) to app_user;
