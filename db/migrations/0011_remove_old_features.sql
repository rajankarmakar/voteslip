-- 0011: the app is now "upload a voter list → download slips". The candidate, company, press,
-- slip-design, format and export features are removed, and their data with them
-- (development phase: nothing to keep).
--
-- image_uploads stays: its verify-then-attach flow and its purge (0007) come back for the
-- per-list poster. Its old rows (candidate photos/symbols, company logos) are deleted; their
-- storage objects are orphaned and harmless in development.

alter table user_settings
  drop column slip_candidate_id,
  drop column slip_format_id,
  drop column serial_mode,
  drop column serial_start,
  drop column paper,
  drop column default_layout;

delete from image_uploads;
alter table image_uploads drop constraint image_uploads_target_check;
alter table image_uploads drop column candidate_id; -- also drops its FK to candidates
alter table image_uploads drop constraint image_uploads_kind_check;
alter table image_uploads add constraint image_uploads_kind_check check (kind in ('poster'));

drop table export_log, slip_formats, candidates, company_profile;
