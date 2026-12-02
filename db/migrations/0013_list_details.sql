-- 0013: each list's slip details, poster and public QR address.
--
-- Slip text (two header lines, footer) and slips per page are shared defaults in
-- user_settings; a new list copies them, and each list keeps its own copy from then on.
-- Centre, area and ward are typed per list (area_name and ward_no already exist).
-- Nothing here is read from the voter list.

alter table user_settings
  add column slip_line1 text not null default '' check (char_length(slip_line1) <= 80),
  add column slip_line2 text not null default '' check (char_length(slip_line2) <= 100),
  add column slip_footer text not null default '' check (char_length(slip_footer) <= 80),
  add column per_page int not null default 6 check (per_page in (4, 6));

alter table voter_documents
  add column center_name text check (char_length(center_name) <= 120),
  add column slip_line1 text not null default '' check (char_length(slip_line1) <= 80),
  add column slip_line2 text not null default '' check (char_length(slip_line2) <= 100),
  add column slip_footer text not null default '' check (char_length(slip_footer) <= 80),
  add column per_page int not null default 6 check (per_page in (4, 6)),
  -- Verified poster image (set only by completePosterUpload); null = no poster.
  add column poster_key text unique,
  -- Public address /p/<qr_code> printed as the slip's QR. 16 hex characters (~60 random
  -- bits from a v4 UUID), so codes cannot be guessed or walked.
  add column qr_code text not null unique
    default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)
    check (qr_code ~ '^[0-9a-f]{16}$');

-- A pending poster upload belongs to one of the user's own lists (composite FK keeps it in
-- the tenant). No poster uploads can exist yet (0011 removed the old ones).
delete from image_uploads;
alter table image_uploads
  add column document_id uuid not null,
  add constraint image_uploads_document
    foreign key (document_id, owner_id) references voter_documents (id, owner_id) on delete cascade;

-- The QR page is public: anyone holding the slip may open it, without signing in. app_user
-- cannot read voter_documents without a tenant (RLS), so it calls this SECURITY DEFINER
-- function, which answers one question for one exact code: does the list exist, and what is
-- its poster's storage key. No other column, and no listing.
create function poster_for_code(p_code text)
returns table (poster_key text)
language sql stable security definer set search_path = public, pg_temp as $$
  select d.poster_key from voter_documents d
  where p_code ~ '^[0-9a-f]{16}$' and d.qr_code = p_code and d.status <> 'pending'
$$;
revoke all on function poster_for_code(text) from public;
grant execute on function poster_for_code(text) to app_user;

-- Cleanup (0007) also removes a due list's poster from storage. Kind 'poster' rows carry
-- the list id; purge_delete still deletes lists only by 'document' ids.
create or replace function purge_due(max_rows int)
returns table (kind text, id uuid, r2_key text)
language sql stable security definer set search_path = public, pg_temp as $$
  (select 'document', d.id, d.r2_key from voter_documents d
    where purge_is_due(d) order by d.created_at limit least(max_rows, 1000))
  union all
  (select 'poster', d.id, d.poster_key from voter_documents d
    where d.poster_key is not null and purge_is_due(d) order by d.created_at limit least(max_rows, 1000))
  union all
  (select 'image', u.id, u.r2_key from image_uploads u
    where u.created_at < now() - interval '1 hour' order by u.created_at limit least(max_rows, 1000))
$$;
