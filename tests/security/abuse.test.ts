// Spec §15 #6 polyglot uploads, #10 rate limits, #12 error bodies, #15 storage access.
import { beforeAll, describe, expect, test } from "bun:test";
import { isCleanImage } from "@/lib/files";

const enc = (s: string) => new TextEncoder().encode(s);
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
const JPEG = cat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), new Uint8Array(64).fill(7), new Uint8Array([0xff, 0xd9]));
const webp = (payload: Uint8Array) => {
  const head = cat(enc("RIFF"), new Uint8Array(4), enc("WEBPVP8 "));
  const out = cat(head, payload);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
};

describe("#6 polyglot images", () => {
  test("clean JPEG / WebP pass", () => {
    expect(isCleanImage(JPEG, "jpeg")).toBe(true);
    expect(isCleanImage(webp(new Uint8Array(32).fill(1)), "webp")).toBe(true);
  });
  test("markup, PDF or trailing data hidden in an image is rejected", () => {
    const html = enc("<html><script>alert(1)</script></html>");
    expect(isCleanImage(cat(JPEG, html), "jpeg")).toBe(false); // appended after EOI
    expect(isCleanImage(cat(JPEG.slice(0, 20), enc("<SCRIPT>x</SCRIPT>"), JPEG.slice(20)), "jpeg")).toBe(false); // inside
    expect(isCleanImage(cat(JPEG.slice(0, 20), enc("%PDF-1.7"), JPEG.slice(20)), "jpeg")).toBe(false);
    expect(isCleanImage(cat(JPEG.slice(0, 20), enc('<svg onload="x">'), JPEG.slice(20)), "jpeg")).toBe(false);
    expect(isCleanImage(cat(webp(new Uint8Array(8)), html), "webp")).toBe(false); // after the RIFF chunk
    expect(isCleanImage(webp(cat(new Uint8Array(8), enc("<?xml version"))), "webp")).toBe(false);
    expect(isCleanImage(JPEG, "webp")).toBe(false);
    expect(isCleanImage(enc('<svg xmlns="http://www.w3.org/2000/svg"/>'), "jpeg")).toBe(false);
  });
});

const storageReady = !!(process.env.TEST_DATABASE_URL && process.env.R2_BUCKET && process.env.R2_ENDPOINT);

describe.skipIf(!storageReady)("#6 polyglot upload end-to-end", () => {
  test("a JPEG+HTML polyglot is rejected after upload and the object deleted", async () => {
    const up = await import("@/lib/uploads");
    const r2 = await import("@/lib/r2");
    const cd = await import("@/lib/data/candidates");
    const tenant = await import("@/lib/db/tenant");
    const s = await import("@/lib/db/schema");
    const U = "user_gate_poly";
    await tenant.withUser(U, (tx) => tx.delete(s.candidates));
    const id = (await cd.saveCandidate(U, { position: "x", name: "y", symbolName: null, slogan: null, electionDate: null }))!;
    const poly = cat(JPEG, enc("<html><script>alert(document.cookie)</script></html>"));
    const init = (await up.createImageUpload(U, { kind: "photo", candidateId: id, contentType: "image/jpeg", size: poly.length }))!;
    await fetch(init.uploadUrl, { method: "PUT", body: new Blob([poly]), headers: init.headers });
    const [row] = await tenant.withUser(U, (tx) => tx.select().from(s.imageUploads));
    expect(await up.completeImageUpload(U, init.uploadId)).toEqual({ ok: false, reason: "invalid_file" });
    expect(await r2.headObject(row.r2Key)).toBeNull();
  });
});

describe.skipIf(!process.env.UPSTASH_REDIS_REST_URL)("#10 rate limits", () => {
  let rl: typeof import("@/lib/ratelimit");
  beforeAll(async () => {
    rl = await import("@/lib/ratelimit");
  });

  test("every limit allows exactly its budget, then blocks", async () => {
    for (const [name, { tokens }] of Object.entries(rl.LIMITS) as [keyof typeof rl.LIMITS, { tokens: number }][]) {
      const id = `gate-${name}-${crypto.randomUUID()}`;
      const results = await Promise.all(Array.from({ length: tokens }, () => rl.allow(name, id)));
      expect({ name, allowed: results.every(Boolean) }).toEqual({ name, allowed: true });
      expect({ name, blocked: !(await rl.allow(name, id)) }).toEqual({ name, blocked: true });
    }
  }, 60_000);

  test("Postgres store (no Upstash, e.g. Railway): same budgets, same blocking", async () => {
    if (!process.env.TEST_DATABASE_URL) return;
    const saved = [process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN];
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    try {
      for (const [name, { tokens }] of Object.entries(rl.LIMITS) as [keyof typeof rl.LIMITS, { tokens: number }][]) {
        const id = `pg-${name}-${crypto.randomUUID()}`;
        const results = await Promise.all(Array.from({ length: tokens }, () => rl.allow(name, id)));
        expect({ name, allowed: results.every(Boolean) }).toEqual({ name, allowed: true });
        expect({ name, blocked: !(await rl.allow(name, id)) }).toEqual({ name, blocked: true });
      }
      expect(await rl.allow("webhook")).toBe(false);
    } finally {
      [process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN] = saved;
    }
  }, 120_000);

  test("Postgres store: app_user can call rate_limit_hit but never touch the table", async () => {
    if (!process.env.TEST_DATABASE_URL) return;
    const postgres = (await import("postgres")).default;
    const sql = postgres(process.env.TEST_DATABASE_URL, { max: 1 });
    try {
      const [r] = await sql`select * from rate_limit_hit('webhook', ${`pg-direct-${crypto.randomUUID()}`}, 1, 60)`;
      expect(r).toEqual({ current_count: 1, previous_count: 0 });
      for (const q of ["select * from rate_limit", "delete from rate_limit", "insert into rate_limit values ('a','b',1,0,now())"]) {
        let err = "";
        try {
          await sql.unsafe(q);
        } catch (e) {
          err = (e as Error).message;
        }
        expect({ q, err }).toEqual({ q, err: "permission denied for table rate_limit" });
      }
      let bad = "";
      try {
        await sql`select * from rate_limit_hit('webhook', ${"x".repeat(200)}, 1, 60)`;
      } catch (e) {
        bad = (e as Error).message;
      }
      expect(bad).toContain("invalid arguments");
    } finally {
      await sql.end();
    }
  });

  test("any one identifier over the limit blocks; no identifier fails closed", async () => {
    const ip = `gate-ip-${crypto.randomUUID()}`;
    for (let i = 0; i < 60; i++) await rl.allow("webhook", ip);
    expect(await rl.allow("webhook", `fresh-user-${crypto.randomUUID()}`, ip)).toBe(false);
    expect(await rl.allow("webhook")).toBe(false);
  });

  test("route answers 429 with a bare code, no detail", async () => {
    const { NextRequest } = await import("next/server");
    const { POST } = await import("@/app/api/webhooks/clerk/route");
    const ip = `2001:db8::${crypto.randomUUID().slice(0, 4)}:${crypto.randomUUID().slice(0, 4)}`;
    const send = () =>
      POST(new NextRequest("http://localhost/api/webhooks/clerk", { method: "POST", body: "{}", headers: { "x-forwarded-for": ip } }));
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) statuses.push((await send()).status);
    expect(statuses.slice(0, 60).every((s) => s === 400)).toBe(true); // unsigned → 400 until the limit
    const last = await send();
    expect(last.status).toBe(429);
    expect(await last.json()).toEqual({ error: "rate_limited" });
  });
});

describe("#12 error bodies carry a code only", () => {
  const leaks = /(\bat \w|node_modules|\.tsx?:\d|Error:|stack|postgres|drizzle|select |SQL)/i;

  test("webhook: garbage and unsigned bodies", async () => {
    const { NextRequest } = await import("next/server");
    const { POST } = await import("@/app/api/webhooks/clerk/route");
    for (const body of ["not json", '{"type":"user.deleted","data":{"id":"x"}}', "x".repeat(70_000)]) {
      const res = await POST(
        new NextRequest("http://localhost/api/webhooks/clerk", {
          method: "POST",
          body,
          headers: { "x-forwarded-for": `2001:db8:1::${crypto.randomUUID().slice(0, 4)}`, "content-length": String(body.length) },
        }),
      );
      const text = await res.text();
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(text).toMatch(/^\{"error":"[a-z_]+"\}$/);
      expect(text).not.toMatch(leaks);
    }
  });

  test("cron: unauthorized", async () => {
    const { GET } = await import("@/app/api/cron/purge/route");
    const res = await GET(new Request("http://localhost/api/cron/purge"));
    expect(res.status).toBe(401);
    expect(await res.text()).toBe('{"error":"unauthorized"}');
  });
});

describe.skipIf(!storageReady)("#15 storage is private", () => {
  test("an object URL without a signature is denied", async () => {
    const r2 = await import("@/lib/r2");
    const key = r2.newObjectKey("user_gate_store", "pdf");
    const put = await r2.presignPut(key, "application/pdf", 9);
    await fetch(put.url, { method: "PUT", body: enc("%PDF-1.4\n"), headers: put.headers });
    const signed = await r2.presignGet(key, 60);
    expect((await fetch(signed)).status).toBe(200);

    const bare = `${process.env.R2_ENDPOINT}/${process.env.R2_BUCKET}/${key}`;
    const res = await fetch(bare);
    expect([401, 403]).toContain(res.status);
    expect(await res.text()).not.toContain("%PDF");
    await r2.deleteObject(key);
  });

  test("a presigned URL that was tampered with is denied", async () => {
    const r2 = await import("@/lib/r2");
    const signed = await r2.presignGet(r2.newObjectKey("user_gate_store", "pdf"), 60);
    const other = signed.replace(/\/pdf\/[0-9a-f-]{36}/, `/pdf/${crypto.randomUUID()}`);
    expect([401, 403]).toContain((await fetch(other)).status);
  });

  test("CORS: only the app origin may call storage from a browser", async () => {
    const preflight = (origin: string) =>
      fetch(`${process.env.R2_ENDPOINT}/${process.env.R2_BUCKET}/u/x/pdf/y`, {
        method: "OPTIONS",
        headers: { Origin: origin, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "content-type" },
      });
    const evil = await preflight("https://evil.example");
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();
    const app = await preflight(process.env.APP_ORIGIN ?? "http://localhost:3000");
    expect(app.headers.get("access-control-allow-origin")).toBe(process.env.APP_ORIGIN ?? "http://localhost:3000");
  });
});
