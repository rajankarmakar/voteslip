// Candidate form: remove buttons show only for images that exist.
import { beforeAll, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  redirect: () => {
    throw new Error("redirect");
  },
  usePathname: () => "/candidates",
  useRouter: () => ({ replace: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));

let CandidateForm: typeof import("@/app/(app)/candidates/CandidateForm").CandidateForm;
beforeAll(async () => {
  ({ CandidateForm } = await import("@/app/(app)/candidates/CandidateForm"));
});

const base = { id: "00000000-0000-4000-8000-000000000001", position: "চেয়ারম্যান", name: "ক", symbolName: null, slogan: null, electionDate: null };

test("no images → no remove buttons", () => {
  const html = renderToStaticMarkup(<CandidateForm candidate={{ ...base, photoUrl: null, symbolUrl: null }} />);
  expect(html).not.toContain("ছবি সরান");
  expect(html).not.toContain("প্রতীক সরান");
});

test("saved photo only → only 'ছবি সরান'", () => {
  const html = renderToStaticMarkup(<CandidateForm candidate={{ ...base, photoUrl: "https://s/p.jpg", symbolUrl: null }} />);
  expect(html).toContain("ছবি সরান");
  expect(html).not.toContain("প্রতীক সরান");
});

test("both saved → both buttons, with accessible names", () => {
  const html = renderToStaticMarkup(<CandidateForm candidate={{ ...base, photoUrl: "https://s/p.jpg", symbolUrl: "https://s/s.jpg" }} />);
  expect(html).toContain('aria-label="প্রার্থীর ছবি সরান"');
  expect(html).toContain('aria-label="প্রতীকের ছবি সরান"');
});
