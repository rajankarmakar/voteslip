"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { ipHash } from "@/lib/audit";
import { deleteDocument, deleteDocuments } from "@/lib/data/documents";
import { allow } from "@/lib/ratelimit";
import { documentIdSchema, documentIdsSchema } from "@/lib/validation/documents";

export async function deleteDocumentAction(documentId: unknown): Promise<{ ok: boolean }> {
  const userId = await requireUser();
  const id = documentIdSchema.safeParse(documentId);
  if (!id.success) return { ok: false };
  const ok = await deleteDocument(userId, id.data, await ipHash());
  revalidatePath("/documents");
  revalidatePath("/documents");
  return { ok };
}

export type BulkDeleteResult = { ok: true; deleted: number } | { ok: false; reason: "invalid" | "rate_limited" };

/** Delete the lists selected in the table (row + stored PDF each). Others' ids are skipped. */
export async function deleteDocumentsAction(documentIds: unknown): Promise<BulkDeleteResult> {
  const userId = await requireUser();
  const ids = documentIdsSchema.safeParse(documentIds);
  if (!ids.success) return { ok: false, reason: "invalid" };
  const ip = await ipHash();
  if (!(await allow("bulkDelete", userId, ip))) return { ok: false, reason: "rate_limited" };
  const deleted = await deleteDocuments(userId, ids.data, ip);
  revalidatePath("/documents");
  revalidatePath("/documents");
  return { ok: true, deleted };
}
