// Test users that make many PDFs need a paid plan, or the free limit (3 a month) stops them.
// Plans are written with the owner role, as the admin's tools do.
import postgres from "postgres";

/** Give each user a paid 12-month period covering now, unless one already does. */
export async function givePaidPlan(...users: string[]): Promise<void> {
  const url = process.env.TEST_DATABASE_URL_MIGRATE;
  if (!url) throw new Error("TEST_DATABASE_URL_MIGRATE is needed to give test users a paid plan");
  const owner = postgres(url, { max: 1, onnotice: () => {} });
  try {
    for (const u of users) {
      await owner`
        insert into subscriptions (owner_id, plan, starts_at, ends_at, amount_bdt, method, created_by)
        select ${u}, '12m', now() - interval '1 day', now() + interval '1 year', 0, 'cash', 'test'
        where not exists (
          select 1 from subscriptions
          where owner_id = ${u} and cancelled_at is null and starts_at <= now() and ends_at > now()
        )`;
    }
  } finally {
    await owner.end();
  }
}
