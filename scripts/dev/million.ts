// Dev only: the 1M-voter run (PR 9). Makes SYNTHETIC voter lists (made-up boxes, no personal
// data) in the TEST database and TEST bucket, asks for every list's slips, runs real worker
// processes (scripts/worker.ts) until all are made, then checks and reports.
//
//   bun --conditions=react-server scripts/dev/million.ts [options]
//     --voters N      total voters (default 1000000)
//     --per-list N    voters per ordinary list (default 3000; one part each at 6 per page)
//     --big N         voters in one big list on top, split into parts (default 30000; 0 = none)
//     --workers N     worker processes (default: as `bun start` would on this machine)
//     --per-page 6|4  slips per sheet (default 6)
//     --keep          leave the data in place afterwards
//
// Needs TEST_DATABASE_URL and TEST_R2_BUCKET (bun run setup); refuses to touch anything else.
import { availableParallelism, totalmem } from "node:os";
import { parseArgs } from "node:util";
import { PDFDocument } from "pdf-lib";
import { workerCount } from "../launcher";
import { syntheticVoterList } from "../../tests/helpers/synthetic-list";

const { values: opt } = parseArgs({
  options: {
    voters: { type: "string", default: "1000000" },
    "per-list": { type: "string", default: "3000" },
    big: { type: "string", default: "30000" },
    workers: { type: "string" },
    "per-page": { type: "string", default: "6" },
    keep: { type: "boolean", default: false },
  },
});
const TOTAL = Number(opt.voters);
const PER_LIST = Number(opt["per-list"]);
const BIG = Number(opt.big);
const PER_PAGE = Number(opt["per-page"]) as 4 | 6;
const WORKERS = opt.workers ? Number(opt.workers) : workerCount({}, { cpus: availableParallelism(), memBytes: totalmem() });
if (![TOTAL, PER_LIST, BIG, WORKERS].every((v) => Number.isInteger(v) && v >= 0) || PER_LIST < 1 || (PER_PAGE !== 4 && PER_PAGE !== 6)) {
  throw new Error("bad options");
}

// ---- TEST database and bucket only (bun loads .env.local, whose DATABASE_URL is the dev one)
const testDb = process.env.TEST_DATABASE_URL;
const testBucket = process.env.TEST_R2_BUCKET;
if (!testDb || !testBucket) throw new Error("TEST_DATABASE_URL and TEST_R2_BUCKET are required (bun run setup)");
process.env.DATABASE_URL = testDb;
process.env.R2_BUCKET = testBucket;
process.env.APP_ORIGIN ??= "https://voteslip.test";

const up = await import("../../lib/uploads");
const slips = await import("../../lib/data/slips");
const lists = await import("../../lib/data/lists");
const account = await import("../../lib/data/account");
const tenant = await import("../../lib/db/tenant");
const s = await import("../../lib/db/schema");
const { and, eq, sql } = await import("drizzle-orm");
const { partsFor } = await import("../../lib/slips/order");

const USER = "user_million_run";
const log = (m: string) => console.log(`[1M] ${m}`);
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const mb = (b: number) => `${(b / 1048576).toFixed(0)} MB`;
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((xs.length * p) / 100))];

// ---- plan: ordinary lists of PER_LIST voters (last one shorter) plus one big list
const sizes: number[] = [];
for (let left = TOTAL - BIG; left > 0; left -= PER_LIST) sizes.push(Math.min(PER_LIST, left));
if (BIG > 0) sizes.push(BIG);
log(`${sizes.length} lists, ${TOTAL.toLocaleString()} voters, ${PER_PAGE} per sheet, ${WORKERS} workers`);

await account.deleteAllUserData(USER);

// ---- setup (not part of the product path): upload each list, store its boxes, mark it checked
const t0 = performance.now();
const sources = new Map<number, Awaited<ReturnType<typeof syntheticVoterList>>>();
const ids: string[] = [];
for (const [i, n] of sizes.entries()) {
  if (!sources.has(n)) sources.set(n, await syntheticVoterList(n));
  const list = sources.get(n)!;
  const init = await up.createPdfUpload(USER, { contentType: "application/pdf", size: list.pdf.length, gender: i % 2 ? "female" : "male" });
  const put = await fetch(init.uploadUrl, { method: "PUT", body: new Blob([list.pdf as BlobPart]), headers: init.headers });
  if (!put.ok) throw new Error(`upload ${i} failed: ${put.status}`);
  await up.completePdfUpload(USER, init.documentId);
  const id = init.documentId;
  await tenant.withUser(USER, async (tx) => {
    for (let k = 0; k < n; k += 5000) {
      await tx.insert(s.voters).values(
        list.voters.slice(k, k + 5000).map((v, j) => ({
          ownerId: USER,
          documentId: id,
          serialNo: k + j + 1,
          readSerial: k + j + 1,
          pageNo: v.pageNo,
          bbox: v.bbox,
        })),
      );
    }
    await tx.update(s.voterDocuments).set({ status: "ocr_done" }).where(eq(s.voterDocuments.id, id));
  });
  await lists.updateListDetails(USER, id, {
    centerName: `কেন্দ্র ${i + 1}`,
    areaName: `এলাকা ${i + 1}`,
    wardNo: (i % 99) + 1,
    slipLine1: "আসন্ন জাতীয় সংসদ নির্বাচন",
    slipLine2: "পরীক্ষামূলক আসন",
    slipFooter: "প্রচারে: পরীক্ষা",
    perPage: PER_PAGE,
  });
  ids.push(id);
  if ((i + 1) % 50 === 0) log(`setup ${i + 1}/${sizes.length} lists`);
}
const setupMs = performance.now() - t0;
log(`setup done in ${secs(setupMs)}`);

// ---- ask for every list's slips (the product path: what "পিডিএফ তৈরি করুন" does)
const askMs: number[] = [];
for (const id of ids) {
  const t = performance.now();
  const v = await slips.requestSlips(USER, id);
  askMs.push(performance.now() - t);
  if (v.state !== "queued") throw new Error(`ask ${id}: ${v.state}`);
}
const expectedParts = sizes.reduce((a, n) => a + partsFor(n, PER_PAGE).length, 0);
log(`asked ${ids.length} lists (${expectedParts} parts): p50 ${pct(askMs, 50).toFixed(0)} ms, p95 ${pct(askMs, 95).toFixed(0)} ms`);

// ---- run the workers until every part is done
const env = { ...process.env, DATABASE_URL: testDb, R2_BUCKET: testBucket } as Record<string, string>;
const procs = Array.from({ length: WORKERS }, (_, i) =>
  Bun.spawn([process.execPath, "--conditions=react-server", "scripts/worker.ts"], {
    env: { ...env, SLIP_WORKER_NAME: `worker ${i + 1}` },
    stdio: ["ignore", "ignore", "inherit"],
  }),
);
const peakRss = new Array<number>(WORKERS).fill(0);
async function sampleRss() {
  for (const [i, p] of procs.entries()) {
    const out = await new Response(Bun.spawn(["ps", "-o", "rss=", "-p", String(p.pid)]).stdout).text();
    const kb = Number(out.trim());
    if (kb) peakRss[i] = Math.max(peakRss[i], kb * 1024);
  }
}
async function progress() {
  const [r] = await tenant.withUser(USER, (tx) =>
    tx
      .select({
        done: sql<number>`count(*) filter (where ${s.slipParts.status} = 'done')::int`,
        failed: sql<number>`count(*) filter (where ${s.slipParts.status} = 'failed')::int`,
        bytes: sql<number>`coalesce(sum(${s.slipParts.sizeBytes}), 0)::float8`,
      })
      .from(s.slipParts)
      .where(eq(s.slipParts.ownerId, USER)),
  );
  return r;
}

const t1 = performance.now();
const pollMs: number[] = [];
let last = { done: 0, failed: 0, bytes: 0 };
try {
  while (true) {
    await Bun.sleep(2_000);
    await sampleRss();
    last = await progress();
    // what the home page's polling costs at this size (20 lists on a page)
    const tp = performance.now();
    await slips.getSlipJobs(USER, ids.slice(0, 20));
    pollMs.push(performance.now() - tp);
    const el = performance.now() - t1;
    if (last.failed > 0) throw new Error(`${last.failed} part(s) failed`);
    process.stdout.write(`\r[1M] ${last.done}/${expectedParts} parts, ${secs(el)}   `);
    if (last.done === expectedParts) break;
    if (el > 2 * 3600_000) throw new Error("gave up after 2 hours");
  }
} finally {
  for (const p of procs) p.kill("SIGTERM");
  await Promise.all(procs.map((p) => p.exited));
  process.stdout.write("\n");
}
const runMs = performance.now() - t1;

// ---- check: every job done with the right parts; sample parts have the right sheet count
const jobs = await slips.getSlipJobs(USER, ids);
for (const [i, id] of ids.entries()) {
  const j = jobs[id];
  const want = partsFor(sizes[i], PER_PAGE).length;
  if (j.state !== "done" || j.parts !== want || j.done !== want) throw new Error(`list ${i}: ${JSON.stringify(j)}`);
}
const samples = [0, Math.floor(ids.length / 2), ids.length - 1];
for (const i of samples) {
  const links = (await slips.slipDownloads(USER, ids[i]))!;
  const parts = partsFor(sizes[i], PER_PAGE);
  for (const l of [links[0], links.at(-1)!]) {
    const pdf = await PDFDocument.load(new Uint8Array(await (await fetch(l.url)).arrayBuffer()));
    const want = parts[l.part].sheets;
    if (pdf.getPageCount() !== want) throw new Error(`list ${i} part ${l.part}: ${pdf.getPageCount()} sheets, want ${want}`);
  }
}
const [{ voters: dbVoters }] = await tenant.withUser(USER, (tx) =>
  tx.select({ voters: sql<number>`count(*)::int` }).from(s.voters).where(and(eq(s.voters.ownerId, USER))),
);

// ---- report
const rows: [string, string][] = [
  ["voters (in database)", dbVoters.toLocaleString()],
  ["lists / parts", `${ids.length} / ${expectedParts}`],
  ["workers", String(WORKERS)],
  ["setup (synthetic data, not product)", secs(setupMs)],
  ["ask, per list (p50 / p95)", `${pct(askMs, 50).toFixed(0)} / ${pct(askMs, 95).toFixed(0)} ms`],
  ["workers: all slips made", secs(runMs)],
  ["throughput", `${Math.round(TOTAL / (runMs / 1000)).toLocaleString()} slips/s`],
  ["slip PDFs in storage", mb(last.bytes)],
  ["worker peak memory (max / each)", `${mb(Math.max(...peakRss))} / ${peakRss.map(mb).join(", ")}`],
  ["home poll, 20 lists (p50 / p95)", `${pct(pollMs, 50).toFixed(0)} / ${pct(pollMs, 95).toFixed(0)} ms`],
  ["checked", `all ${ids.length} jobs done; ${samples.length * 2} sample parts have the right sheet count`],
];
console.log("\n| | |\n|---|---|");
for (const [k, v] of rows) console.log(`| ${k} | ${v} |`);

if (!opt.keep) {
  await account.deleteAllUserData(USER);
  log("cleaned up (data and storage)");
}
process.exit(0);
