import "server-only";
import { NextResponse } from "next/server";

const NO_STORE = { "Cache-Control": "private, no-store" };

/** Generic JSON error: a stable code, never internals or stack traces (spec §15 #12). */
export function jsonError(status: number, code: string) {
  return NextResponse.json({ error: code }, { status, headers: NO_STORE });
}

export function jsonOk(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/**
 * State-changing route handlers that rely on cookies must come from our own origin (spec §7).
 * APP_ORIGIN is the canonical origin (e.g. https://voteslip.example).
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const expected = process.env.APP_ORIGIN;
  if (!origin || !expected) return false;
  try {
    return new URL(origin).origin === new URL(expected).origin;
  } catch {
    return false;
  }
}

/** Parse a JSON body with a size cap; returns undefined on any problem. */
export async function readJson(req: Request, maxBytes = 8 * 1024): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > maxBytes) return undefined;
  try {
    const text = await req.text();
    if (text.length > maxBytes) return undefined;
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
