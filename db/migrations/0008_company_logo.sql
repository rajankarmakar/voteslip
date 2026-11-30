-- 0008: company logo uploads reuse image_uploads (verify-then-attach flow, purge of stale rows).
-- A logo belongs to the user's company profile, not to a candidate.

alter table image_uploads alter column candidate_id drop not null;
alter table image_uploads drop constraint image_uploads_kind_check;
alter table image_uploads add constraint image_uploads_kind_check check (kind in ('photo', 'symbol', 'logo'));
alter table image_uploads add constraint image_uploads_target_check
  check ((kind = 'logo') = (candidate_id is null));
