-- 0014: slip PDF jobs. One job per list: its slips split into parts of ≤ 500 sheets
-- (lib/slips/order), each part one PDF in storage. Workers (scripts/worker.ts) make the parts;
-- several workers share a big list's parts, a small list is one part.
--
-- A job keeps a snapshot of what it prints (`spec`) and a fingerprint of it plus the list's
-- boxes. Asking again with the same fingerprint reuses the PDFs; a changed setting, poster or
-- scan gives a new fingerprint, and the old job (and its files) is replaced.

create table slip_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  document_id uuid not null unique, -- one job per list
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  -- SlipSpec without the poster bytes (lib/slips/jobs.ts JobSpec): text, per_page, QR url, poster key.
  spec jsonb not null,
  total int not null check (total between 1 and 1000000),
  status text not null default 'queued' check (status in ('queued', 'done', 'failed')),
  error text check (char_length(error) <= 500),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint slip_jobs_id_owner unique (id, owner_id),
  foreign key (document_id, owner_id) references voter_documents (id, owner_id) on delete cascade
);

create table slip_parts (
  job_id uuid not null,
  owner_id text not null,
  part int not null check (part >= 0),
  start int not null check (start >= 0),
  count int not null check (count between 1 and 3000),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts int not null default 0,
  claimed_at timestamptz,
  r2_key text unique, -- u/<owner>/slips/<list id>/<job id>/part-<n>.pdf
  size_bytes int,
  primary key (job_id, part),
  foreign key (job_id, owner_id) references slip_jobs (id, owner_id) on delete cascade
);
-- the workers' queue: oldest queued part first
create index slip_parts_queue on slip_parts (status, claimed_at) where status in ('queued', 'running');

do $$
declare t text;
begin
  foreach t in array array['slip_jobs', 'slip_parts']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format($p$create policy tenant_isolation on %I
      using (owner_id = current_setting('app.user_id', true))
      with check (owner_id = current_setting('app.user_id', true))$p$, t);
    execute format('grant select, insert, update, delete on %I to app_user', t);
    -- the SECURITY DEFINER functions below run as the owner role (forced RLS applies to it too)
    execute format('create policy worker_owner on %I to %I using (true) with check (true)', t, current_user);
  end loop;
end $$;

-- A worker serves every tenant, which app_user cannot (RLS). It calls this to take ONE part:
-- the next queued part, or one whose worker died (running for over 10 minutes). It learns
-- only the part's job, number and owner, and does everything else under withUser(owner).
-- A part tried 3 times fails its job.
create function claim_slip_part()
returns table (job_id uuid, part int, owner_id text)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare j uuid; p int; o text; tries int;
begin
  loop
    select s.job_id, s.part, s.owner_id, s.attempts into j, p, o, tries
    from slip_parts s
    where s.status = 'queued' or (s.status = 'running' and s.claimed_at < now() - interval '10 minutes')
    order by s.claimed_at nulls first, s.job_id, s.part
    for update skip locked
    limit 1;
    if j is null then return; end if;
    if tries >= 3 then
      update slip_parts s set status = 'failed' where s.job_id = j and s.part = p;
      update slip_jobs s set status = 'failed', error = 'part ' || p || ' failed 3 times', finished_at = now()
        where s.id = j and s.status = 'queued';
      continue;
    end if;
    update slip_parts s set status = 'running', claimed_at = now(), attempts = s.attempts + 1
      where s.job_id = j and s.part = p;
    return query select j, p, o;
    return;
  end loop;
end $$;
revoke all on function claim_slip_part() from public;
grant execute on function claim_slip_part() to app_user;

-- Cleanup (0007, 0013) also removes a due list's slip PDFs. They are all stored under one
-- folder per list (u/<owner>/slips/<list id>/), so a 'slips' row carries that folder, however
-- many parts the list had; the rows go with the list (cascade).
create or replace function purge_due(max_rows int)
returns table (kind text, id uuid, r2_key text)
language sql stable security definer set search_path = public, pg_temp as $$
  (select 'document', d.id, d.r2_key from voter_documents d
    where purge_is_due(d) order by d.created_at limit least(max_rows, 1000))
  union all
  (select 'poster', d.id, d.poster_key from voter_documents d
    where d.poster_key is not null and purge_is_due(d) order by d.created_at limit least(max_rows, 1000))
  union all
  (select 'slips', d.id, 'u/' || d.owner_id || '/slips/' || d.id || '/' from voter_documents d
    where d.status <> 'pending' and purge_is_due(d) order by d.created_at limit least(max_rows, 1000))
  union all
  (select 'image', u.id, u.r2_key from image_uploads u
    where u.created_at < now() - interval '1 hour' order by u.created_at limit least(max_rows, 1000))
$$;
