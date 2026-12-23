-- 0022: the super admin's users list shows each user's name and phone, and nothing else of
-- user_settings (no address, slip text or settings). A SECURITY DEFINER function, not a policy:
-- a policy would open every column. It refuses anyone but the admin (is_super_admin(), 0021).
-- user_settings already lets the owner role read every row (purge_owner, 0007).
-- Emails are never stored: they come from Clerk.

create function admin_profiles()
returns table (owner_id text, full_name text, phone text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not is_super_admin() then
    raise exception 'only the super admin' using errcode = '42501';
  end if;
  return query select s.owner_id, s.full_name, s.phone from user_settings s;
end $$;

revoke all on function admin_profiles() from public;
grant execute on function admin_profiles() to app_user;
