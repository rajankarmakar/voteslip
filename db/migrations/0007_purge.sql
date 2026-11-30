-- 0007: retention + cleanup job (spec §7 "Cleanup job", §8 "Retention").
--
-- The purge cron runs across all tenants, which app_user can never do (RLS).
-- Instead app_user may call two SECURITY DEFINER functions owned by the owner role.
-- They can only ever touch rows that are already due for deletion by policy:
--   * voter lists older than the owner's retention_days (default 90)
--   * voter lists still `pending` after 1 hour (abandoned uploads)
--   * image uploads still pending after 1 hour
-- Step 1 lists due rows (so storage objects are deleted first), step 2 deletes them,
-- re-checking the same condition.

-- Forced RLS applies to the table owner too; a non-superuser owner (hosted Postgres)
-- needs its own policy so these functions can see due rows. Only the owner role gets it.
do $$
declare t text;
begin
  foreach t in array array['voter_documents', 'image_uploads', 'user_settings']
  loop
    execute format('create policy purge_owner on %I to %I using (true) with check (true)', t, current_user);
  end loop;
end $$;

create function purge_is_due(d voter_documents) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select (d.status = 'pending' and d.created_at < now() - interval '1 hour')
      or d.created_at < now() - make_interval(days => coalesce(
           (select s.retention_days from user_settings s where s.owner_id = d.owner_id), 90))
$$;

create function purge_due(max_rows int)
returns table (kind text, id uuid, r2_key text)
language sql stable security definer set search_path = public, pg_temp as $$
  (select 'document', d.id, d.r2_key from voter_documents d
    where purge_is_due(d) order by d.created_at limit least(max_rows, 1000))
  union all
  (select 'image', u.id, u.r2_key from image_uploads u
    where u.created_at < now() - interval '1 hour' order by u.created_at limit least(max_rows, 1000))
$$;

create function purge_delete(document_ids uuid[], upload_ids uuid[])
returns int
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare a int; b int;
begin
  delete from voter_documents d where d.id = any(document_ids) and purge_is_due(d); -- voters cascade
  get diagnostics a = row_count;
  delete from image_uploads u where u.id = any(upload_ids) and u.created_at < now() - interval '1 hour';
  get diagnostics b = row_count;
  return a + b;
end $$;

revoke all on function purge_is_due(voter_documents), purge_due(int), purge_delete(uuid[], uuid[]) from public;
grant execute on function purge_due(int), purge_delete(uuid[], uuid[]) to app_user;
