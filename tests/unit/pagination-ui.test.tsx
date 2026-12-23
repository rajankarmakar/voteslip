// Renders the pagination bar with mocked navigation: links keep other filters, Bangla digits.
import { beforeAll, describe, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

let search = "ward=2&q=%E0%A6%95&page=3&size=10";
// mock.module lasts for the whole test run: keep Next's real exports (notFound, redirect, ...)
// for the server code later files import, and replace only the client hooks.
const realNavigation = { ...(await import("next/navigation")) };
mock.module("next/navigation", () => ({
  ...realNavigation,
  usePathname: () => "/documents",
  useRouter: () => ({ replace: () => {} }),
  useSearchParams: () => new URLSearchParams(search),
}));

let Pagination: typeof import("@/components/Pagination").Pagination;
beforeAll(async () => {
  ({ Pagination } = await import("@/components/Pagination"));
});

const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&"));

describe("Pagination", () => {
  test("count line, numbered pages, current page marked, other params kept", () => {
    const html = renderToStaticMarkup(<Pagination total={95} page={3} size={10} digits="bn" label="lists" />);
    expect(html).toContain("মোট ৯৫ টি তালিকা · ২১–৩০ দেখানো হচ্ছে");
    expect(html).toContain('aria-current="page"');
    const links = hrefs(html);
    expect(links).toContain("/documents?ward=2&q=%E0%A6%95&page=2&size=10"); // ‹ আগের
    expect(links).toContain("/documents?ward=2&q=%E0%A6%95&page=4&size=10"); // পরের ›
    expect(links).toContain("/documents?ward=2&q=%E0%A6%95&size=10"); // page 1 drops ?page
    expect(links).toContain("/documents?ward=2&q=%E0%A6%95&page=10&size=10"); // last page
    expect(html).toContain(">…<");
  });

  test("first and last page disable the arrows", () => {
    search = "size=20";
    const first = renderToStaticMarkup(<Pagination total={45} page={1} size={20} digits="en" />);
    expect(first).toContain('class="pg off"');
    expect(hrefs(first).some((h) => h.includes("page=0"))).toBe(false);
    const last = renderToStaticMarkup(<Pagination total={45} page={3} size={20} digits="en" />);
    expect(hrefs(last).some((h) => h.includes("page=4"))).toBe(false);
    expect(last).toContain("41–45");
  });

  test("single page: no page links, size selector still shown; empty table: nothing", () => {
    const one = renderToStaticMarkup(<Pagination total={7} page={1} size={10} digits="bn" />);
    expect(hrefs(one)).toEqual([]);
    expect(one).toContain("প্রতি পাতায়");
    expect(one).toContain('<option value="custom">কাস্টম</option>');
    expect(renderToStaticMarkup(<Pagination total={0} page={1} size={10} digits="bn" />)).toBe("");
  });

  test("a non-preset size shows the custom box filled in", () => {
    const html = renderToStaticMarkup(<Pagination total={200} page={1} size={35} digits="en" />);
    expect(html).toContain('value="35"');
    expect(html).toContain("ঠিক আছে");
  });
});
