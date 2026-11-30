"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ipHash } from "@/lib/audit";
import { finishProcessing, saveOcrPage, startProcessing } from "@/lib/data/ocr";
import { missingSerials } from "@/lib/ocr/parse";
import { allow } from "@/lib/ratelimit";
import { finishOcrSchema, saveOcrPageSchema } from "@/lib/validation/ocr";

const startSchema = z.object({ documentId: z.uuid(), restart: z.boolean() }).strict();

export async function startOcrAction(raw: unknown) {
  const userId = await requireUser();
  const p = startSchema.safeParse(raw);
  if (!p.success) return { ok: false as const, error: "invalid_request" };
  const r = await startProcessing(userId, p.data.documentId, p.data.restart, await ipHash());
  return r ? { ok: true as const, pdfUrl: r.pdfUrl } : { ok: false as const, error: "not_found" };
}

export async function saveOcrPageAction(raw: unknown) {
  const userId = await requireUser();
  if (!(await allow("ocrSave", userId))) return { ok: false as const, error: "rate_limited" };
  const p = saveOcrPageSchema.safeParse(raw);
  if (!p.success) return { ok: false as const, error: "invalid_request" };
  return (await saveOcrPage(userId, p.data)) ? { ok: true as const } : { ok: false as const, error: "not_found" };
}

export async function finishOcrAction(raw: unknown) {
  const userId = await requireUser();
  const p = finishOcrSchema.safeParse(raw);
  if (!p.success) return { ok: false as const, error: "invalid_request" };
  const r = await finishProcessing(userId, p.data, await ipHash());
  if (!r) return { ok: false as const, error: "not_found" };
  const expected = p.data.expectedCount;
  return {
    ok: true as const,
    found: r.found,
    flagged: r.flagged,
    expected,
    missing: expected ? missingSerials(r.serials, expected).slice(0, 200) : [],
  };
}
