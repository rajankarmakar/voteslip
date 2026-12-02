// Documents table render: one checkbox per row + select-all, labels escaped (§15 #8).
import { beforeAll, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: () => {
    throw new Error("redirect");
  },
  usePathname: () => "/documents",
  useRouter: () => ({ replace: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));

let DocumentsTable: typeof import("@/app/(app)/documents/DocumentsTable").DocumentsTable;
beforeAll(async () => {
  ({ DocumentsTable } = await import("@/app/(app)/documents/DocumentsTable"));
});

const row = (i: number, fileName: string | null, status: "pending" | "uploaded" | "ocr_done" = "uploaded") => ({
  id: `00000000-0000-4000-8000-00000000000${i}`,
  fileName,
  wardNo: 1,
  areaName: "এলাকা",
  areaNo: null,
  gender: "male" as const,
  pageCount: 6,
  status,
  voterCount: 66,
  createdAt: new Date(),
});

test("checkboxes for each row and select-all; markup in names stays text", () => {
  const XSS = "<img src=x onerror=alert(1)>";
  const html = renderToStaticMarkup(
    <DocumentsTable rows={[row(1, XSS), row(2, "b.pdf", "pending"), row(3, "c.pdf", "ocr_done")]} digits="bn" />,
  );
  expect(html.match(/type="checkbox"/g)?.length).toBe(4);
  expect(html).toContain('aria-label="এই পাতার সব তালিকা নির্বাচন করুন"');
  expect(html).toContain('aria-label="নির্বাচন করুন: b.pdf"');
  expect(html).not.toContain("<img src=x");
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(html).toContain("৬৬"); // Bangla digits
  expect(html).not.toContain("নির্বাচিত মুছুন"); // bar only appears once something is selected
  // the uploaded list opens to box finding, the ready one to its slip details; pending has no link
  expect(html.match(/দেখুন/g)?.length).toBe(2);
  expect(html).toContain(`/documents/${row(1, null).id}/process`);
  expect(html).toContain(`/documents/${row(3, null).id}/details`);
});
