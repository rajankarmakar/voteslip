"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { ipHash } from "@/lib/audit";
import { confirmDocument, listVoters, reviewPdfUrl, updateVoter } from "@/lib/data/review";
import { allow } from "@/lib/ratelimit";
import { listVotersSchema, voterEditSchema } from "@/lib/validation/review";

export async function listVotersAction(raw: unknown) {
  const userId = await requireUser();
  const p = listVotersSchema.safeParse(raw);
  if (!p.success) return null;
  return listVoters(userId, p.data.documentId, p.data.afterSerial, p.data.onlyFlagged);
}

export async function saveVoterAction(raw: unknown) {
  const userId = await requireUser();
  if (!(await allow("reviewEdit", userId))) return { ok: false as const, error: "rate_limited" };
  const p = voterEditSchema.safeParse(raw);
  if (!p.success) {
    const fields = [...new Set(p.error.issues.map((i) => String(i.path[0])))];
    return { ok: false as const, error: "invalid", fields };
  }
  const row = await updateVoter(userId, p.data, await ipHash());
  return row ? { ok: true as const, row } : { ok: false as const, error: "not_found" };
}

export async function confirmAction(documentId: unknown) {
  const userId = await requireUser();
  const id = z.uuid().safeParse(documentId);
  if (!id.success) return null;
  const r = await confirmDocument(userId, id.data, await ipHash());
  revalidatePath("/documents");
  revalidatePath("/dashboard");
  return r;
}

export async function pdfUrlAction(documentId: unknown) {
  const userId = await requireUser();
  const id = z.uuid().safeParse(documentId);
  if (!id.success) return null;
  return reviewPdfUrl(userId, id.data);
}
