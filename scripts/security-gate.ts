// HTTP part of the pre-launch security gate (PROJECT_SPEC.md §15 #1, #9, #12),
// run against a live server with NO session:
//   bun scripts/security-gate.ts http://localhost:3000          (dev: allows 'unsafe-eval')
//   bun scripts/security-gate.ts http://localhost:3000 --prod   (CI against `next start`)
// Only signed-out GET/POST requests; nothing is created or changed.

export {}; // module: top-level await

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const prod = process.argv.includes("--prod");
const id = "00000000-0000-4000-8000-000000000000";
const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "✓" : "✗"} ${what}`);
  if (!ok) failures.push(what);
};

// Stack traces, file paths, library or SQL names must never reach a client.
const LEAK = /(\n\s+at \S|node_modules\/|webpack-internal|\.tsx?:\d+:\d+|"stack"|PostgresError|drizzle|syntax error at)/;

async function req(path: string, init: RequestInit = {}) {
  const res = await fetch(base + path, { redirect: "manual", ...init });
  const body = await res.text();
  // Dev HTML embeds Next devtools module paths by design; HTML is only judged in --prod.
  const html = (res.headers.get("content-type") ?? "").includes("text/html");
  if (prod || !html) check(!LEAK.test(body), `#12 ${init.method ?? "GET"} ${path}: no stack/internals in body`);
  return { res, body };
}

// ---- #1 every page signed out: redirect to sign-in, or 404. Never 200 with data.
const PAGES = [
  "/", "/?page=2", "/dashboard", "/documents", `/documents/${id}/details`,
  "/candidates", `/candidates?id=${id}`, "/formats", "/designs", "/export", `/export/${id}`, "/settings",
  "/press", "/press/print", "/company", "/no-such-page", "/admin", "/admin/users", "/upgrade", "/settings/subscription",
];
for (const p of PAGES) {
  const { res } = await req(p);
  const loc = res.headers.get("location") ?? "";
  // Clerk development instances may first bounce through their own handshake endpoint.
  const toSignIn = /^\/sign-in|\/v1\/client\/handshake/.test(new URL(loc || "/", base).pathname);
  const ok = ([302, 303, 307, 308].includes(res.status) && toSignIn) || res.status === 404;
  check(ok, `#1 GET ${p} signed out → ${res.status} ${loc ? "→ " + new URL(loc, base).pathname : ""}`);
}
// The slip's QR page is public on purpose; unknown or malformed codes are a plain 404.
for (const p of ["/p/0000000000000000", "/p/not-a-code", "/p/..%2Fdocuments"]) {
  const { res } = await req(p);
  check(res.status === 404, `#1 GET ${p} (public QR page, unknown code) → 404 (${res.status})`);
}
if (prod) {
  const { res } = await req("/dev/ocr");
  check(res.status === 404 || [307, 308].includes(res.status), `#1 /dev/ocr is not served in production (${res.status})`);
}

// ---- #1 APIs signed out
const json = (body: unknown, origin = true) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...(origin ? { origin: base } : {}) },
  body: JSON.stringify(body),
});
for (const p of ["/api/uploads/init", "/api/uploads/complete"]) {
  const signedOut = await req(p, json({ contentType: "application/pdf", size: 10, gender: "male" }));
  check(signedOut.res.status === 401 && signedOut.body === '{"error":"unauthorized"}', `#1 POST ${p} signed out → 401 (${signedOut.res.status})`);
  const crossSite = await req(p, { ...json({}), headers: { "content-type": "application/json", origin: "https://evil.example" } });
  check(crossSite.res.status === 403, `#1 POST ${p} from another origin → 403 (${crossSite.res.status})`);
  const get = await req(p);
  check(get.res.status === 405, `#1 GET ${p} → 405 (${get.res.status})`);
}
const cron = await req("/api/cron/purge");
check(cron.res.status === 401, `#1 GET /api/cron/purge without secret → 401 (${cron.res.status})`);
const hook = await req("/api/webhooks/clerk", json({ type: "user.deleted", data: { id: "user_x" } }, false));
check([400, 429].includes(hook.res.status), `#1/#11 unsigned Clerk webhook → 400 (${hook.res.status})`);

// ---- #9 headers on a real HTML page
const { res: page } = await req("/sign-in");
check(page.status === 200, `#9 /sign-in renders (${page.status})`);
const h = (k: string) => page.headers.get(k) ?? "";
const csp = h("content-security-policy");
const directive = (name: string) => csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(name + " ")) ?? "";
const scriptSrc = directive("script-src");
check(!!csp, "#9 Content-Security-Policy present");
check(/'nonce-[A-Za-z0-9+/=]{16,}'/.test(scriptSrc) && scriptSrc.includes("'strict-dynamic'"), "#9 script-src uses a nonce + strict-dynamic");
check(!scriptSrc.includes("'unsafe-inline'"), "#9 script-src has no 'unsafe-inline'");
if (prod) check(!scriptSrc.includes("'unsafe-eval'"), "#9 script-src has no 'unsafe-eval' (production)");
check(directive("frame-ancestors") === "frame-ancestors 'none'", "#9 frame-ancestors 'none'");
check(directive("object-src") === "object-src 'none'", "#9 object-src 'none'");
check(directive("base-uri") === "base-uri 'self'", "#9 base-uri 'self'");
check(/max-age=\d{8,}/.test(h("strict-transport-security")), "#9 Strict-Transport-Security");
check(h("x-content-type-options") === "nosniff", "#9 X-Content-Type-Options: nosniff");
check(h("x-frame-options") === "DENY", "#9 X-Frame-Options: DENY");
check(!!h("referrer-policy"), "#9 Referrer-Policy");
check(!!h("permissions-policy"), "#9 Permissions-Policy");
check(h("cross-origin-opener-policy") === "same-origin", "#9 Cross-Origin-Opener-Policy: same-origin");
check(!h("x-powered-by"), "#9 no X-Powered-By");
check(h("cache-control").includes("no-store"), "#9 HTML is Cache-Control: no-store");
const nonce = scriptSrc.match(/'nonce-([^']+)'/)?.[1];
const second = (await fetch(base + "/sign-in", { redirect: "manual" })).headers.get("content-security-policy") ?? "";
check(!!nonce && !second.includes(nonce), "#9 nonce changes per request");

console.log(failures.length ? `\n✗ ${failures.length} check(s) failed` : "\n✓ HTTP security gate passed");
process.exit(failures.length ? 1 : 0);
