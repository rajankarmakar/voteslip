-- 0024: the daily plan job's timeline entries.
--
-- Once a day (with the purge, scripts/start.ts → /api/cron/purge) the app calls plan_daily(now).
-- For each paid run (a live period that no other live period continues) it writes:
--   reminder_7d  when the run ends in 2..7 Bangladesh calendar days,
--   reminder_1d  when it ends tomorrow or today,
--   expired      once it has ended (stamped at its end, not at the run).
-- Cancelled periods get none: cancelling writes its own entry. account_events_once (0021)
-- keeps each entry to one per period, so running it twice, or on two replicas, adds nothing.
-- Nothing changes state: the plan rules already treat an ended period as over.
--
-- SECURITY DEFINER because it reads every user's periods; app_user may only run it, and it
-- writes system entries (created_by null) of these three kinds and nothing else.

create function plan_daily(p_now timestamptz) returns table (reminders int, expired int)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r int;
  e int;
begin
  with run_end as (
    select s.id, s.owner_id, s.plan, s.ends_at,
           (s.ends_at at time zone 'Asia/Dhaka')::date - (p_now at time zone 'Asia/Dhaka')::date as days
    from subscriptions s
    where s.cancelled_at is null
      and not exists (
        select 1 from subscriptions n
        where n.owner_id = s.owner_id and n.id <> s.id and n.cancelled_at is null
          and n.starts_at <= s.ends_at and n.ends_at > s.ends_at)
  ), added as (
    insert into account_events (owner_id, kind, at, subscription_id, detail)
    select owner_id, case when days <= 1 then 'reminder_1d' else 'reminder_7d' end, p_now, id,
           jsonb_build_object('plan', plan, 'endsAt', ends_at, 'daysLeft', days)
    from run_end
    where ends_at > p_now and days <= 7
    on conflict (subscription_id, kind) where kind in ('reminder_7d', 'reminder_1d', 'expired') do nothing
    returning 1
  )
  select count(*) into r from added;

  with run_end as (
    select s.id, s.owner_id, s.plan, s.ends_at
    from subscriptions s
    where s.cancelled_at is null and s.ends_at <= p_now
      and not exists (
        select 1 from subscriptions n
        where n.owner_id = s.owner_id and n.id <> s.id and n.cancelled_at is null
          and n.starts_at <= s.ends_at and n.ends_at > s.ends_at)
  ), added as (
    insert into account_events (owner_id, kind, at, subscription_id, detail)
    select owner_id, 'expired', ends_at, id, jsonb_build_object('plan', plan, 'endsAt', ends_at)
    from run_end
    on conflict (subscription_id, kind) where kind in ('reminder_7d', 'reminder_1d', 'expired') do nothing
    returning 1
  )
  select count(*) into e from added;

  return query select r, e;
end
$$;
revoke all on function plan_daily(timestamptz) from public;
grant execute on function plan_daily(timestamptz) to app_user;
