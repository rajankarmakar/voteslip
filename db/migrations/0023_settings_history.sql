-- 0023: the activity log also shows changes to prices and payment numbers (app_settings,
-- 0021). One row per save, with what changed: { field: [old, new] }. Append-only: the admin
-- reads and adds, nobody updates or deletes. No user data in it.

create table app_settings_history (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  changed_by text not null check (char_length(changed_by) between 1 and 128),
  changes jsonb not null
    check (jsonb_typeof(changes) = 'object' and changes <> '{}' and pg_column_size(changes) <= 4096)
);
create index app_settings_history_at on app_settings_history (at desc);

alter table app_settings_history enable row level security;
alter table app_settings_history force row level security;
create policy owner_all on app_settings_history to current_user using (true) with check (true);
create policy admin_read on app_settings_history for select to app_user using (is_super_admin());
create policy admin_insert on app_settings_history for insert to app_user
  with check (is_super_admin() and changed_by = current_setting('app.user_id', true));

grant select, insert on app_settings_history to app_user;
