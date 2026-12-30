"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { ipHash } from "@/lib/audit";
import { deleteDocument } from "@/lib/data/documents";
import { deleteFile, listGallery, type DeleteFileResult, type GalleryItem } from "@/lib/data/files";
import { firstSheet, getListDetails, scanState, updateListDetails, type FirstSheet, type ListDetailsView } from "@/lib/data/lists";
import { finishProcessing, saveOcrPage, startProcessing } from "@/lib/data/ocr";
import { saveTextStyle, updateSlipDefaults } from "@/lib/data/settings";
import { styleBookSchema } from "@/lib/slips/text-style";
import { getSlipJobs, requestSlips, slipDownloads, type SlipBlocked, type SlipDownload, type SlipJobView } from "@/lib/data/slips";
import { allow } from "@/lib/ratelimit";
import { createList, setListPoster } from "@/lib/uploads";
import { documentIdSchema, documentIdsSchema } from "@/lib/validation/documents";
import { finishOcrSchema, saveOcrPageSchema } from "@/lib/validation/ocr";
import { listDetailsSchema, slipTextSchema } from "@/lib/validation/slip";
import { newListSchema, setPosterSchema } from "@/lib/validation/upload";

// The home screen's actions: scan a list in the browser, save its details and the shared
// slip text, ask for its slip PDFs, watch them being made, download, delete.

type Fail = { ok: false; error: string };

// ---------------------------------------------------------------- new list (from a gallery PDF)

/**
 * A new list from a PDF already in the gallery (just uploaded, or uploaded before). `scanned`
 * is set when an earlier check of the same PDF was copied: no scan needed.
 */
export async function createListAction(
  raw: unknown,
): Promise<{ ok: true; documentId: string; scanned: { found: number; expected: number | null } | null } | Fail> {
  const userId = await requireUser();
  const p = newListSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "invalid_request" };
  const ip = await ipHash();
  if (!(await allow("settings", userId, ip))) return { ok: false, error: "rate_limited" };
  const documentId = await createList(userId, p.data, ip);
  if (!documentId) return { ok: false, error: "not_found" };
  revalidatePath("/");
  return { ok: true, documentId, scanned: await scanState(userId, documentId) };
}

// ---------------------------------------------------------------- gallery

const kindSchema = z.enum(["pdf", "image"]);

/** The user's gallery files of one kind, for the picker. */
export async function galleryAction(raw: unknown): Promise<GalleryItem[] | null> {
  const userId = await requireUser();
  const kind = kindSchema.safeParse(raw);
  if (!kind.success) return null;
  return listGallery(userId, kind.data);
}

/** Delete a gallery file (a PDF only when no list uses it; an image comes off its lists). */
export async function deleteFileAction(raw: unknown): Promise<DeleteFileResult | { ok: false; reason: "rate_limited" }> {
  const userId = await requireUser();
  const id = z.uuid().safeParse(raw);
  if (!id.success) return { ok: false, reason: "not_found" };
  const ip = await ipHash();
  if (!(await allow("bulkDelete", userId, ip))) return { ok: false, reason: "rate_limited" };
  const r = await deleteFile(userId, id.data, ip);
  if (r.ok) {
    revalidatePath("/");
    revalidatePath("/media");
  }
  return r;
}

// ---------------------------------------------------------------- scan (boxes found in the browser)

const startSchema = z.object({ documentId: z.uuid(), restart: z.boolean() }).strict();

export async function startScanAction(raw: unknown): Promise<{ ok: true; pdfUrl: string } | Fail> {
  const userId = await requireUser();
  const p = startSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "invalid_request" };
  const r = await startProcessing(userId, p.data.documentId, p.data.restart, await ipHash());
  return r ? { ok: true, pdfUrl: r.pdfUrl } : { ok: false, error: "not_found" };
}

export async function saveScanPageAction(raw: unknown): Promise<{ ok: true } | Fail> {
  const userId = await requireUser();
  if (!(await allow("ocrSave", userId))) return { ok: false, error: "rate_limited" };
  const p = saveOcrPageSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "invalid_request" };
  return (await saveOcrPage(userId, p.data)) ? { ok: true } : { ok: false, error: "not_found" };
}

export async function finishScanAction(raw: unknown) {
  const userId = await requireUser();
  const p = finishOcrSchema.safeParse(raw);
  if (!p.success) return { ok: false as const, error: "invalid_request" };
  const r = await finishProcessing(userId, p.data, await ipHash());
  if (!r) return { ok: false as const, error: "not_found" };
  return { ok: true as const, ...r };
}

// ---------------------------------------------------------------- details

/** One list's details for the edit panel (poster as a 5-minute link). */
export async function listDetailsAction(raw: unknown): Promise<ListDetailsView | null> {
  const userId = await requireUser();
  const id = documentIdSchema.safeParse(raw);
  if (!id.success) return null;
  return getListDetails(userId, id.data);
}

/** The banner design's preview: the first printed sheet's voter boxes (positions only). */
const firstSheetSchema = z.object({ documentId: z.uuid(), perPage: z.union([z.literal(4), z.literal(6)]) }).strict();

export async function firstSheetAction(raw: unknown): Promise<FirstSheet | null> {
  const userId = await requireUser();
  const p = firstSheetSchema.safeParse(raw);
  if (!p.success) return null;
  return firstSheet(userId, p.data.documentId, p.data.perPage);
}

const saveListSchema = z.object({ documentId: z.uuid(), details: z.unknown() }).strict();

/** Save one list's centre, area, ward, gender, slip text and per-page choice. */
export async function saveListAction(raw: unknown): Promise<{ ok: true } | Fail> {
  const userId = await requireUser();
  const p = saveListSchema.safeParse(raw);
  const d = p.success ? listDetailsSchema.safeParse(p.data.details) : null;
  if (!p.success || !d?.success) return { ok: false, error: "invalid_request" };
  const ip = await ipHash();
  if (!(await allow("settings", userId, ip))) return { ok: false, error: "rate_limited" };
  if (!(await updateListDetails(userId, p.data.documentId, d.data, ip))) return { ok: false, error: "not_found" };
  revalidatePath("/");
  return { ok: true };
}

/** The home form's slip text and per-page choice become the defaults for the next list. */
export async function saveDefaultsAction(raw: unknown): Promise<{ ok: true } | Fail> {
  const userId = await requireUser();
  const p = slipTextSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "invalid_request" };
  if (!(await allow("settings", userId, await ipHash()))) return { ok: false, error: "rate_limited" };
  await updateSlipDefaults(userId, p.data);
  return { ok: true };
}

/** The home form's text sizes and weights, saved for the user as they change (or are reset). */
export async function saveTextStyleAction(raw: unknown): Promise<{ ok: true } | Fail> {
  const userId = await requireUser();
  const p = styleBookSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "invalid_request" };
  if (!(await allow("textStyle", userId, await ipHash()))) return { ok: false, error: "rate_limited" };
  await saveTextStyle(userId, p.data);
  return { ok: true };
}

/** Set a list's poster to a gallery image, or take it off (fileId null). The image stays in the gallery. */
export async function setPosterAction(raw: unknown): Promise<{ ok: boolean }> {
  const userId = await requireUser();
  const p = setPosterSchema.safeParse(raw);
  if (!p.success) return { ok: false };
  const ip = await ipHash();
  if (!(await allow("settings", userId, ip))) return { ok: false };
  const ok = await setListPoster(userId, p.data.documentId, p.data.fileId, ip);
  if (ok) revalidatePath("/");
  return { ok };
}

export async function deleteListAction(raw: unknown): Promise<{ ok: boolean }> {
  const userId = await requireUser();
  const id = documentIdSchema.safeParse(raw);
  if (!id.success) return { ok: false };
  const ip = await ipHash();
  if (!(await allow("bulkDelete", userId, ip))) return { ok: false };
  const ok = await deleteDocument(userId, id.data, ip);
  if (ok) revalidatePath("/");
  return { ok };
}

// ---------------------------------------------------------------- slip PDFs

/** Ask for a list's slip PDFs (the same ones again when nothing changed). */
export async function requestSlipsAction(
  raw: unknown,
): Promise<{ ok: true; job: SlipJobView } | Fail | ({ ok: false; error: SlipBlocked["reason"] } & Omit<SlipBlocked, "state" | "reason">)> {
  const userId = await requireUser();
  const id = documentIdSchema.safeParse(raw);
  if (!id.success) return { ok: false, error: "invalid_request" };
  const ip = await ipHash();
  if (!(await allow("slips", userId, ip))) return { ok: false, error: "rate_limited" };
  const r = await requestSlips(userId, id.data, ip);
  if (r.state === "blocked") return { ok: false, error: r.reason, limit: r.limit, resetsAt: r.resetsAt, note: r.note };
  return { ok: true, job: r };
}

/** Progress of the lists on screen, polled while any is being made. */
export async function slipJobsAction(raw: unknown): Promise<Record<string, SlipJobView> | null> {
  const userId = await requireUser();
  const ids = documentIdsSchema.safeParse(raw);
  if (!ids.success) return null;
  return getSlipJobs(userId, ids.data);
}

/** Fresh 5-minute download links, made at the moment of the click. */
export async function slipDownloadsAction(raw: unknown): Promise<SlipDownload[] | null> {
  const userId = await requireUser();
  const id = documentIdSchema.safeParse(raw);
  if (!id.success) return null;
  return slipDownloads(userId, id.data);
}
