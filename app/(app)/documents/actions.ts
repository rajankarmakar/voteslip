"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { ipHash } from "@/lib/audit";
import { deleteDocument } from "@/lib/data/documents";
import { documentIdSchema } from "@/lib/validation/documents";

export async function deleteDocumentAction(documentId: unknown): Promise<{ ok: boolean }> {
  const userId = await requireUser();
  const id = documentIdSchema.safeParse(documentId);
  if (!id.success) return { ok: false };
  const ok = await deleteDocument(userId, id.data, await ipHash());
  revalidatePath("/documents");
  revalidatePath("/dashboard");
  return { ok };
}
