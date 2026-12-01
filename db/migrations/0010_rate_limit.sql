-- 0010: Postgres-backed rate limiter (spec §7 "Abuse protection"), used when Upstash is not
-- configured (e.g. Railway). Same algorithm as the Redis one in lib/ratelimit.ts: one counter
-- per (limit, identifier, fixed window slot).
--
-- app_user has no grant on the table: it may only call rate_limit_hit(), a SECURITY DEFINER
-- function that increments one counter and reads the previous window's. Identifiers are user
-- ids and salted IP hashes, never raw IPs.

create table rate_limit (
  name text not null,
  id text not null,
  slot bigint not null,
  count int not null,
  expires_at timestamptz not null,
  primary key (name, id, slot)
);
create index rate_limit_expires on rate_limit (expires_at);
revoke all on rate_limit from public;

create function rate_limit_hit(p_name text, p_id text, p_slot bigint, p_window_sec int)
returns table (current_count int, previous_count int)
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare c int; p int;
begin
  if length(p_name) > 32 or length(p_id) > 128 or p_window_sec not between 1 and 86400 then
    raise exception 'rate_limit_hit: invalid arguments';
  end if;
  -- Atomic upsert: concurrent hits on one counter serialise on its row.
  insert into rate_limit as r (name, id, slot, count, expires_at)
  values (p_name, p_id, p_slot, 1, now() + make_interval(secs => p_window_sec * 2))
  on conflict (name, id, slot) do update set count = r.count + 1
  returning r.count into c;
  select r.count into p from rate_limit r where r.name = p_name and r.id = p_id and r.slot = p_slot - 1;
  -- Expired windows are only ever read as "previous": drop them now and then.
  if random() < 0.01 then
    delete from rate_limit where expires_at < now();
  end if;
  return query select c, coalesce(p, 0);
end $$;

revoke all on function rate_limit_hit(text, text, bigint, int) from public;
grant execute on function rate_limit_hit(text, text, bigint, int) to app_user;
