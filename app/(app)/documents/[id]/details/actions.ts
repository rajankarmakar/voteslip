"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { ipHash } from "@/lib/audit";
import { removePoster, updateListDetails } from "@/lib/data/lists";
import { getSlipJob, requestSlips, slipDownloads, type SlipDownload, type SlipJobView } from "@/lib/data/slips";
import { allow } from "@/lib/ratelimit";
import { documentIdSchema } from "@/lib/validation/documents";
import { listDetailsSchema } from "@/lib/validation/slip";

export type SaveDetailsState = { ok: boolean; message: string } | null;

const FIELDS = ["centerName", "areaName", "wardNo", "slipLine1", "slipLine2", "slipFooter", "perPage"] as const;
const BUSY = "অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।";

export async function saveDetailsAction(_prev: SaveDetailsState, formData: FormData): Promise<SaveDetailsState> {
  const userId = await requireUser();
  const id = documentIdSchema.safeParse(formData.get("documentId"));
  // Only known fields are read; .strict() then guards the object.
  const raw = Object.fromEntries(FIELDS.map((f) => [f, formData.get(f) ?? undefined]));
  const parsed = listDetailsSchema.safeParse(raw);
  if (!id.success || !parsed.success) return { ok: false, message: "তথ্য সঠিক নয়। আবার দেখুন।" };

  const ip = await ipHash();
  if (!(await allow("settings", userId, ip))) return { ok: false, message: BUSY };
  if (!(await updateListDetails(userId, id.data, parsed.data, ip))) return { ok: false, message: "তালিকাটি পাওয়া যায়নি।" };

  revalidatePath(`/documents/${id.data}/details`);
  return { ok: true, message: "সংরক্ষিত হয়েছে" };
}

export async function removePosterAction(raw: unknown): Promise<{ ok: boolean }> {
  const userId = await requireUser();
  const id = documentIdSchema.safeParse(raw);
  if (!id.success) return { ok: false };
  const ip = await ipHash();
  if (!(await allow("settings", userId, ip))) return { ok: false };
  const ok = await removePoster(userId, id.data, ip);
  if (ok) revalidatePath(`/documents/${id.data}/details`);
  return { ok };
}

/** Ask for the list's slip PDFs (reused when nothing changed). */
export async function requestSlipsAction(raw: unknown): Promise<{ ok: true; job: SlipJobView } | { ok: false; error: string }> {
  const userId = await requireUser();
  const id = documentIdSchema.safeParse(raw);
  if (!id.success) return { ok: false, error: "invalid_request" };
  const ip = await ipHash();
  if (!(await allow("slips", userId, ip))) return { ok: false, error: "rate_limited" };
  return { ok: true, job: await requestSlips(userId, id.data, ip) };
}

/** Progress, polled while the workers make the PDFs. */
export async function slipJobAction(raw: unknown): Promise<SlipJobView | null> {
  const userId = await requireUser();
  const id = documentIdSchema.safeParse(raw);
  if (!id.success) return null;
  return getSlipJob(userId, id.data);
}

/** Fresh 5-minute download links, made at the moment of the click. */
export async function slipDownloadsAction(raw: unknown): Promise<SlipDownload[] | null> {
  const userId = await requireUser();
  const id = documentIdSchema.safeParse(raw);
  if (!id.success) return null;
  return slipDownloads(userId, id.data);
}
