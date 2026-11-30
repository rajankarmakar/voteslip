// Poster → JPG in the browser (components/PosterJpgButton.tsx). The live <svg> is cloned,
// its fonts and images are embedded as data: URLs, and it is drawn onto a canvas at the
// chosen size. Same drawing as the preview and print, so the JPG matches them exactly.
import { POSTER_H, POSTER_W } from "@/lib/poster/size";
import { toAsciiDigits } from "@/lib/text";

export const JPG_PRESETS = [
  { key: "s", label: "ছোট", width: 1125, hint: "ফেসবুক, হোয়াটসঅ্যাপ" },
  { key: "m", label: "মাঝারি (২×)", width: 2250, hint: "ফোনে ঝকঝকে, ছোট প্রিন্ট" },
  { key: "l", label: "বড় (৩×)", width: 3375, hint: "A4 পর্যন্ত প্রিন্ট (৩০০ dpi)" },
] as const;
export const JPG_MIN_WIDTH = 300;
export const JPG_MAX_WIDTH = 8000; // larger canvases fail on many phones and browsers
export const JPG_QUALITY = 0.92;

/** Height for a width, keeping the poster's fixed 1125:996 shape. */
export function heightFor(width: number): number {
  return Math.round((width * POSTER_H) / POSTER_W);
}

/** "২২৫০" / "2250" → 2250, or null if not a whole number within the limits. */
export function parseCustomWidth(input: string): number | null {
  const s = toAsciiDigits(input.trim());
  if (!/^\d{1,5}$/.test(s)) return null;
  const n = Number(s);
  return n >= JPG_MIN_WIDTH && n <= JPG_MAX_WIDTH ? n : null;
}

/** Safe download name: "poster-<name>-<w>x<h>.jpg" (Bangla kept, path/reserved characters removed). */
export function jpgFileName(name: string | null | undefined, width: number): string {
  const base = (name ?? "")
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60);
  return `poster${base ? `-${base}` : ""}-${width}x${heightFor(width)}.jpg`;
}

async function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

async function fetchDataUrl(url: string): Promise<string> {
  const res = await fetch(url, { mode: "cors", credentials: "omit" });
  if (!res.ok) throw new Error("fetch_failed");
  return toDataUrl(await res.blob());
}

/** Resolve `var(--x)` font stacks to the page's real family names. */
function resolveVars(css: string): string {
  const root = getComputedStyle(document.documentElement);
  return css.replace(/var\((--[\w-]+)\)/g, (_, name: string) => root.getPropertyValue(name).trim() || "sans-serif");
}

/** @font-face rules (same-origin stylesheets) for the given families, with fonts inlined. */
async function embeddedFontCss(families: Set<string>): Promise<string> {
  const rules: CSSFontFaceRule[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let list: CSSRuleList;
    try {
      list = sheet.cssRules;
    } catch {
      continue; // cross-origin sheet
    }
    for (const rule of Array.from(list)) {
      if (rule instanceof CSSFontFaceRule) {
        const fam = rule.style.getPropertyValue("font-family").replace(/["']/g, "").trim();
        if (families.has(fam)) rules.push(rule);
      }
    }
  }
  const css = await Promise.all(
    rules.map(async (rule) => {
      const src = rule.style.getPropertyValue("src");
      const urls = [...src.matchAll(/url\((["']?)([^"')]+)\1\)/g)].map((m) => m[2]);
      let out = rule.cssText;
      for (const u of urls) {
        if (u.startsWith("data:")) continue;
        const abs = new URL(u, rule.parentStyleSheet?.href ?? document.baseURI).href;
        out = out.split(u).join(await fetchDataUrl(abs));
      }
      return out;
    }),
  );
  return css.join("\n");
}

/** Draw the poster <svg> at `width` px and return a JPG. Throws on failure (e.g. too large). */
export async function posterToJpeg(svg: SVGSVGElement, width: number, quality = JPG_QUALITY): Promise<Blob> {
  const height = heightFor(width);
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.removeAttribute("class");
  clone.setAttribute("style", "");

  // Fonts: concrete family names instead of CSS variables, and the font files embedded.
  const families = new Set<string>();
  for (const el of Array.from(clone.querySelectorAll<SVGElement>("[style]"))) {
    const style = el.getAttribute("style") ?? "";
    if (!style.includes("font-family")) continue;
    const resolved = resolveVars(style);
    el.setAttribute("style", resolved);
    const stack = resolved.match(/font-family:\s*([^;]+)/)?.[1] ?? "";
    for (const f of stack.split(",")) families.add(f.replace(/["']/g, "").trim());
  }
  const fontCss = await embeddedFontCss(families);

  // Images (candidate photo + symbol): embedded so the canvas isn't blocked or tainted.
  await Promise.all(
    Array.from(clone.querySelectorAll("image")).map(async (img) => {
      const href = img.getAttribute("href");
      if (href && !href.startsWith("data:")) img.setAttribute("href", await fetchDataUrl(new URL(href, document.baseURI).href));
    }),
  );

  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = fontCss;
  clone.insertBefore(style, clone.firstChild);

  const svgText = new XMLSerializer().serializeToString(clone);
  const url = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.decoding = "sync";
    img.src = url;
    await img.decode();
    // Embedded fonts can finish a moment after decode in some browsers: draw on the next frame.
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50)));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas_failed");
    ctx.fillStyle = "#fff"; // JPG has no transparency
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new Error("encode_failed");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
