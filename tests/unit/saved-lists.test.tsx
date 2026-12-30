// Home table render (PR 8): each list's PDF state and action; typed text stays text (§15 #8).
import { beforeAll, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { HomeRow } from "@/lib/data/lists";
import type { SlipJobView } from "@/lib/data/slips";

// mock.module lasts for the whole test run: keep Next's real exports (notFound, redirect, ...)
// for the server code later files import, and replace only the client hooks.
const realNavigation = { ...(await import("next/navigation")) };
mock.module("next/navigation", () => ({
  ...realNavigation,
  usePathname: () => "/",
  useRouter: () => ({ replace: () => {}, refresh: () => {}, push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));
// Server actions are never called while rendering; keep their server-only imports out.
const never = async () => {
  throw new Error("not called while rendering");
};
mock.module("@/app/(app)/actions", () =>
  Object.fromEntries(
    [
      "startScanAction", "saveScanPageAction", "finishScanAction", "listDetailsAction", "firstSheetAction", "saveListAction",
      "saveDefaultsAction", "setPosterAction", "createListAction", "galleryAction", "deleteFileAction", "deleteListAction", "requestSlipsAction", "slipJobsAction",
      "slipDownloadsAction", "saveTextStyleAction",
    ].map((k) => [k, never]),
  ),
);

let SavedLists: typeof import("@/app/(app)/home/SavedLists").SavedLists;
let SlipPreview: typeof import("@/app/(app)/home/SlipPreview").SlipPreview;
let NewSlip: typeof import("@/app/(app)/home/NewSlip").NewSlip;
beforeAll(async () => {
  ({ NewSlip } = await import("@/app/(app)/home/NewSlip"));
  ({ SavedLists } = await import("@/app/(app)/home/SavedLists"));
  ({ SlipPreview } = await import("@/app/(app)/home/SlipPreview"));
});

const id = (i: number) => `00000000-0000-4000-8000-00000000000${i}`;
const row = (i: number, patch: Partial<HomeRow> = {}): HomeRow => ({
  id: id(i),
  fileName: `list${i}.pdf`,
  centerName: "কেন্দ্র",
  areaName: `এলাকা ${i}`,
  wardNo: 9,
  gender: "female",
  perPage: 6,
  design: "classic",
  status: "ocr_done",
  problem: null,
  voterCount: 287,
  createdAt: new Date("2026-12-01T05:00:00Z"),
  ...patch,
});

const XSS = "<img src=x onerror=alert(1)>";
const sort = { key: "date" as const, dir: "desc" as const, hrefs: { date: "/generated?dir=asc", name: "/generated?sort=name&dir=asc", ward: "/generated?sort=ward&dir=desc", voters: "/generated?sort=voters&dir=desc" } };
const extra = { dates: { [id(1)]: "১ ডিসে, ১১:০০" }, sort, empty: "এখনো কোনো তালিকা নেই।" };

test("each state shows its own action; markup in typed text stays text", () => {
  const jobs: Record<string, SlipJobView> = {
    [id(1)]: { state: "done", total: 287, parts: 1, done: 1, error: null },
    [id(2)]: { state: "queued", total: 3120, parts: 2, done: 1, error: null },
    [id(3)]: { state: "stale" },
    [id(4)]: { state: "none" },
  };
  const rows = [
    row(1, { areaName: XSS, centerName: XSS }),
    row(2),
    row(3, { perPage: 4, design: "banner" }),
    row(4),
    row(5, { status: "uploaded", voterCount: 0 }),
    row(6, { status: "failed", problem: "ক্রমিক ১২ পাওয়া যায়নি" }),
  ];
  const html = renderToStaticMarkup(<SavedLists rows={rows} jobs={jobs} total={6} page={1} size={20} digits="bn" ocrLang="ben" {...extra} />);
  expect(html).not.toContain("<img src=x");
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(html).toContain("২৮৭"); // Bangla digits
  expect(html).toContain("ডিজাইন ও প্রতি পাতায়");
  expect(html).toContain("ছবির ব্যানার");
  expect(html).toContain("QR কোডসহ");
  expect(html).toContain("ডাউনলোড");
  expect(html).toContain("তৈরি হচ্ছে ৫০%");
  expect(html).toContain("লেখা বদলেছে");
  expect(html).toContain("আবার তৈরি করুন");
  expect(html).toContain(">তৈরি করুন<");
  expect(html).toContain("তালিকা পড়ুন");
  expect(html).toContain("তালিকা মেলেনি");
  expect(html).toContain("ক্রমিক ১২ পাওয়া যায়নি");
  expect(html).not.toContain("ZIP");
  expect(html).toContain("১ ডিসে, ১১:০০"); // made-at, formatted by the page
  expect(html).toContain('aria-sort="descending"'); // the "তৈরি" column is the current order
  expect(html).toContain('href="/generated?sort=voters&amp;dir=desc"');
});

test("no lists: a short hint instead of an empty table", () => {
  const html = renderToStaticMarkup(<SavedLists rows={[]} jobs={{}} total={0} page={1} size={20} digits="bn" ocrLang="ben" {...extra} />);
  expect(html).toContain("এখনো কোনো তালিকা নেই");
  expect(html).not.toContain("<table");
});

test("slip preview: typed text as text, a placeholder for the voter's box, never voter details", () => {
  const html = renderToStaticMarkup(
    <SlipPreview
      text={{ line1: XSS, line2: "দ্বিতীয়", footer: "নিচে", centerName: "কেন্দ্র", areaName: "এলাকা", wardNo: 9 }}
      perPage={6}
      digits="bn"
    />,
  );
  expect(html).not.toContain("<img src=x");
  expect(html).toContain("ওয়ার্ড: ০৯");
  expect(html).toContain("ভোটারের বক্স — তালিকা থেকে হুবহু");
  expect(html).not.toContain("পিতা");
});

test("new slip form: centre, area and ward come after the second line and before the footer, text pre-filled", async () => {
  const { DEFAULT_SLIP_TEXT } = await import("@/lib/validation/slip");
  const html = renderToStaticMarkup(<NewSlip defaults={DEFAULT_SLIP_TEXT} digits="bn" ocrLang="ben" />);
  const at = (label: string) => html.indexOf(label);
  const order = ["শিরোনাম (প্রথম লাইন)", "দ্বিতীয় লাইন", "কেন্দ্রের নাম", "ভোটার এলাকা", "ওয়ার্ড", "নিচের লাইন (তৈরি করেছে)"].map(at);
  expect(order.every((i) => i > 0)).toBe(true);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  expect(html).toContain(`value="${DEFAULT_SLIP_TEXT.slipFooter}"`);
  expect(html).toContain('value="বরকইট সরকারি প্রাথমিক বিদ্যালয়"');
  expect(html).toContain('value="শীতলপুর"');
  expect(html).toMatch(/<label for="slip-ward"[^>]*>ওয়ার্ড<\/label>/);
  expect(html).toMatch(/<input id="slip-ward"[^>]*inputMode="numeric"[^>]*value="৯"/); // typed, shown in Bangla digits
});

test("new slip form: each line has a size and a weight beside its label, starting from today's print", async () => {
  const { DEFAULT_SLIP_TEXT } = await import("@/lib/validation/slip");
  const html = renderToStaticMarkup(<NewSlip defaults={DEFAULT_SLIP_TEXT} digits="bn" ocrLang="ben" />);
  expect(html.match(/aria-label="[^"]*: লেখার আকার"/g)?.length).toBeGreaterThanOrEqual(6);
  expect(html.match(/<select aria-label="[^"]*: লেখা কতটা মোটা"/g)).toHaveLength(6);
  expect(html).toMatch(/aria-label="শিরোনাম \(প্রথম লাইন\): লেখার আকার"[^>]*value="৩০"/);
  // the inputs show the slip's own face
  expect(html).toMatch(/<input id="slip-line1"[^>]*style="[^"]*font-family:var\(--font-slip\)/);
});

test("new slip form: remembered sizes come back on the next visit", async () => {
  const { DEFAULT_SLIP_TEXT } = await import("@/lib/validation/slip");
  const textStyle = { "classic6-landscape": { line1: { size: 36, weight: 700 as const } } };
  const html = renderToStaticMarkup(<NewSlip defaults={{ ...DEFAULT_SLIP_TEXT, textStyle }} digits="bn" ocrLang="ben" />);
  expect(html).toMatch(/aria-label="শিরোনাম \(প্রথম লাইন\): লেখার আকার"[^>]*value="৩৬"/);
  expect(html).toMatch(/<input id="slip-line1"[^>]*style="[^"]*font-size:36px/);
  // changed sizes can go back to the defaults
  expect(html).toMatch(/<button type="button"[^>]*>(?:(?!<\/button>).)*মূল আকারে ফেরান<\/button>/);
  expect(html).not.toMatch(/disabled=""[^>]*>(?:(?!<\/button>).)*মূল আকারে ফেরান/);
});

test("new slip form: nothing changed, nothing to reset; portrait sizes are not landscape's", async () => {
  const { DEFAULT_SLIP_TEXT } = await import("@/lib/validation/slip");
  const textStyle = { "classic6-portrait": { line1: { size: 24, weight: 900 as const } } };
  const html = renderToStaticMarkup(<NewSlip defaults={{ ...DEFAULT_SLIP_TEXT, textStyle }} digits="bn" ocrLang="ben" />);
  // the form starts landscape: today's 30, and reset is off
  expect(html).toMatch(/aria-label="শিরোনাম \(প্রথম লাইন\): লেখার আকার"[^>]*value="৩০"/);
  expect(html).toMatch(/disabled=""[^>]*>(?:(?!<\/button>).)*মূল আকারে ফেরান/);
});

test("new slip form: 6 per page starts selected (even if 4 was saved); only the list is needed to make", async () => {
  const { DEFAULT_SLIP_TEXT } = await import("@/lib/validation/slip");
  const html = renderToStaticMarkup(<NewSlip defaults={{ ...DEFAULT_SLIP_TEXT, perPage: 4 }} digits="bn" ocrLang="ben" />);
  const radios = [...html.matchAll(/<input type="radio" name="perPage"[^>]*>/g)].map((m) => m[0]);
  expect(radios.length).toBe(2);
  expect(radios[0]).toContain('checked=""'); // ৬টি comes first
  expect(radios[1]).not.toContain('checked=""');
  // no list yet: the button waits for one, and says so
  expect(html).toMatch(/<button type="button" class="btn self-start[^"]*"[^>]*disabled=""[^>]*>পিডিএফ তৈরি করুন<\/button>/);
  expect(html).toContain("শুধু ভোটার তালিকা দিন");
});

test("banner preview: a whole first sheet of 6, picture or text banner, real boxes once cut, empty slots left out", async () => {
  const { BannerPreview } = await import("@/app/(app)/home/BannerPreview");
  const text = { line1: XSS, line2: "দ্বিতীয়", footer: "নিচে", centerName: "কেন্দ্র", areaName: "এলাকা", wardNo: 9 };
  const placeholders = renderToStaticMarkup(<BannerPreview text={text} digits="bn" pictureUrl={null} boxes={null} perPage={6} orientation="landscape" />);
  expect(placeholders).not.toContain("<img src=x");
  expect(placeholders.match(/ভোটারের বক্স — তালিকা থেকে হুবহু/g)).toHaveLength(6);
  expect(placeholders.match(/ওয়ার্ড: ০৯/g)).toHaveLength(6);
  expect(placeholders).toContain("দ্বিতীয়"); // no picture: the lines stand in the banner

  const cut = renderToStaticMarkup(
    <BannerPreview text={text} digits="bn" pictureUrl="blob:pic" boxes={{ total: 5, slots: ["blob:1", "blob:2", "blob:3", "blob:4", "blob:5", null] }} perPage={6} orientation="landscape" />,
  );
  expect(cut.match(/src="blob:pic"/g)).toHaveLength(5);
  expect(cut).toContain('src="blob:5"');
  expect(cut).not.toContain("ভোটারের বক্স");
  expect(cut).not.toContain("দ্বিতীয়"); // the picture replaces the text banner
});

test("banner preview at 4 per page: four slips on a portrait sheet", async () => {
  const { BannerPreview } = await import("@/app/(app)/home/BannerPreview");
  const text = { line1: "এক", line2: "দুই", footer: "", centerName: "কেন্দ্র", areaName: "এলাকা", wardNo: 1 };
  const html = renderToStaticMarkup(<BannerPreview text={text} digits="bn" pictureUrl={null} boxes={null} perPage={4} orientation="portrait" />);
  expect(html.match(/ভোটারের বক্স — তালিকা থেকে হুবহু/g)).toHaveLength(4);
  expect(html).toContain("width:2100px;height:2970px"); // A4 portrait
});

test("new slip form: when blocked, the red box shows, the make button is disabled, and the list can still be saved", async () => {
  const { DEFAULT_SLIP_TEXT } = await import("@/lib/validation/slip");
  const html = renderToStaticMarkup(
    <NewSlip defaults={DEFAULT_SLIP_TEXT} digits="bn" ocrLang="ben" blocked={{ title: "শেষ", text: "অপেক্ষা করুন", upgrade: "আপগ্রেড করুন" }} />,
  );
  expect(html).toContain('role="alert"');
  expect(html).toContain('href="/upgrade"');
  expect(html).toContain("তালিকা সংরক্ষণ করুন");
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>পিডিএফ তৈরি করুন<\/button>/);
  const suspended = renderToStaticMarkup(<NewSlip defaults={DEFAULT_SLIP_TEXT} digits="bn" ocrLang="ben" blocked={{ title: "স্থগিত", text: "x", upgrade: null }} />);
  expect(suspended).not.toContain('href="/upgrade"');
});
