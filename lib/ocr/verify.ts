// Is a scanned list safe to print? Pure; runs on the server over the saved rows.
//
// Every voter's slip shows the government's own box, copied unchanged, so a slip can never show
// wrong details. What CAN go wrong is the box order or count: a box missed, found twice, or
// read out of order would put slips out of sequence or leave a voter out. Each box's position
// gives its serial (1, 2, 3 …); the serial OCR read off the box is the independent check:
//
// - a read with one misread padding zero ("৮৪০৯" for ০৪০৯) agrees (see sameSerial);
// - a single box whose read serial disagrees while its neighbours agree is an OCR misread of
//   that number (tolerated, counted);
// - two or more boxes in a row that disagree (a missing, extra or swapped box shifts every
//   following box), or a disagreeing last box, fail the list;
// - a "মাইগ্রেট হয়েছে" box (no voter, only its serial) takes part in the order check like any
//   box, but is not a voter: the cover total counts the other boxes only;
// - the cover page's total, when read, must equal the number of voter boxes; more boxes than the
//   total pass when the order holds through a read last box (an empty box kept: an extra slip); when it cannot be read,
//   the last box's own serial must be read (and, as above, agree), so the list's end is checked;
// - a page whose layout looked wrong fails the list;
// - too few readable serials to check the order fails the list.
// A failed list gets no PDF; the user uploads a clearer file.

export type ScannedRow = { serialNo: number; readSerial: number | null; pageNo: number; migrated?: boolean };

export type Problem =
  | { code: "empty" }
  | { code: "page_layout"; pages: number[] }
  | { code: "count_unknown" }
  | { code: "count"; expected: number; found: number }
  | { code: "unreadable"; readable: number; found: number }
  | { code: "order"; pageNo: number; serialNo: number; readSerial: number }
  | { code: "serials" };

export type Verdict = { ok: boolean; problems: Problem[]; misreads: number };

/**
 * Does a read serial match the box's position? The list prints serials zero-padded to four
 * digits ("০৪০৯"), and OCR can misread one padding "০" as another digit ("৮৪০৯" → 8409). Such a
 * read still matches: only a padding zero differs, never a digit of the serial itself, so a
 * missing or extra box (which shifts the serial by one or more) never passes as a match.
 */
export function sameSerial(read: number | null, serial: number): boolean {
  if (read == null) return false;
  if (read === serial) return true;
  const want = String(serial);
  const pad = 4 - want.length;
  const got = String(read);
  if (pad <= 0 || got.length !== 4 || !got.endsWith(want)) return false;
  return [...got.slice(0, pad)].filter((d) => d !== "0").length === 1;
}

/** Below this share of readable serials the order cannot be checked. */
export const MIN_READABLE = 0.8;

export function verifyList(
  rows: ScannedRow[],
  opts: { expectedCount: number | null; suspiciousPages: number[] },
): Verdict {
  const problems: Problem[] = [];
  const sorted = [...rows].sort((a, b) => a.serialNo - b.serialNo);

  const voterCount = sorted.filter((r) => !r.migrated).length;
  if (voterCount === 0) return { ok: false, problems: [{ code: "empty" }], misreads: 0 };
  // positions must be exactly 1..n (the server stores what the scan assigned; guard anyway)
  if (sorted.some((r, i) => r.serialNo !== i + 1)) problems.push({ code: "serials" });

  if (opts.suspiciousPages.length) problems.push({ code: "page_layout", pages: [...new Set(opts.suspiciousPages)].sort((a, b) => a - b) });

  const readable = sorted.filter((r) => r.readSerial != null).length;
  if (readable < sorted.length * MIN_READABLE) problems.push({ code: "unreadable", readable, found: sorted.length });

  // Order: look at readable boxes only, in position order.
  const read = sorted.filter((r) => r.readSerial != null);
  const bad = read.map((r) => !sameSerial(r.readSerial, r.serialNo));
  let misreads = 0;
  for (let i = 0; i < read.length; i++) {
    if (!bad[i]) continue;
    const prevBad = i > 0 && bad[i - 1];
    const nextBad = i + 1 < read.length && bad[i + 1];
    const isLast = i === read.length - 1;
    if (prevBad || nextBad || isLast) {
      // report the first box of each failing run
      if (!prevBad) problems.push({ code: "order", pageNo: read[i].pageNo, serialNo: read[i].serialNo, readSerial: read[i].readSerial! });
    } else {
      misreads++;
    }
  }

  // Count. When the order holds through a read last box, every box of the list was found once:
  // more voter boxes than the cover's total can then only be a box without a voter taken for
  // one (an extra slip, nobody left out), so it does not stop the list. Fewer still does: a
  // voter's box taken for an empty one would leave that voter without a slip.
  const last = sorted[sorted.length - 1];
  const orderProven = !problems.some((p) => p.code === "order") && sameSerial(last.readSerial, last.serialNo);
  if (opts.expectedCount == null) {
    if (last.readSerial == null) problems.push({ code: "count_unknown" });
  } else if (voterCount < opts.expectedCount || (voterCount > opts.expectedCount && !orderProven)) {
    problems.push({ code: "count", expected: opts.expectedCount, found: voterCount });
  }

  return { ok: problems.length === 0, problems, misreads };
}

const bn = (n: number) => String(n).replace(/[0-9]/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);

/** One line per problem, for the list's status (Bangla). */
export function describeProblems(problems: Problem[]): string {
  return problems
    .map((p) => {
      switch (p.code) {
        case "empty":
          return "কোনো ভোটার বক্স পাওয়া যায়নি।";
        case "page_layout":
          return `পাতা ${p.pages.map(bn).join(", ")}: বক্সের সারি ঠিকমতো বোঝা যায়নি।`;
        case "count_unknown":
          return "প্রথম পাতার মোট ভোটার সংখ্যা ও শেষ বক্সের ক্রমিক — কোনোটিই পড়া যায়নি, তাই সব ভোটার পাওয়া গেছে কিনা নিশ্চিত নয়।";
        case "count":
          return `তালিকায় ${bn(p.expected)} জন ভোটার, কিন্তু ${bn(p.found)}টি বক্স পাওয়া গেছে।`;
        case "unreadable":
          return `মাত্র ${bn(p.readable)} / ${bn(p.found)}টি বক্সের ক্রমিক পড়া গেছে, ক্রম যাচাই করা যায়নি।`;
        case "order":
          return `পাতা ${bn(p.pageNo)}: ${bn(p.serialNo)} নম্বর জায়গায় ক্রমিক ${bn(p.readSerial)} পাওয়া গেছে — বক্স বাদ পড়েছে বা ক্রম ভুল।`;
        case "serials":
          return "বক্সের ক্রমিক সাজানো নয়।";
      }
    })
    .join("\n");
}
