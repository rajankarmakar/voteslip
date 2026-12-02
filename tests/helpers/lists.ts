// Server-side upload helpers for tests and dev scripts: the same init → PUT → complete path the
// browser takes (lib/uploads), then a list made from the gallery PDF (migration 0016).
// lib/uploads is imported lazily: tests skip themselves when the database is not configured.
import type { NewList } from "@/lib/validation/upload";

const uploads = () => import("@/lib/uploads");

/** Put bytes into the user's gallery; returns the file id (an existing one for the same bytes). */
export async function uploadFile(user: string, bytes: Uint8Array, kind: "pdf" | "image" = "pdf", fileName?: string): Promise<string> {
  const { createFileUpload, completeFileUpload } = await uploads();
  const contentType = kind === "pdf" ? "application/pdf" : "image/jpeg";
  const init = await createFileUpload(user, { kind, contentType, size: bytes.length, fileName } as Parameters<typeof createFileUpload>[1]);
  if (init.reused) return init.fileId;
  const put = await fetch(init.uploadUrl, { method: "PUT", body: new Blob([bytes as BlobPart]), headers: init.headers });
  if (!put.ok) throw new Error(`upload failed: ${put.status}`);
  const done = await completeFileUpload(user, init.fileId);
  if (!done.ok) throw new Error(`upload rejected: ${done.reason}`);
  return done.fileId;
}

/** Upload a voter-list PDF and make a list of it. */
export async function uploadedList(
  user: string,
  pdf: Uint8Array,
  meta: Omit<NewList, "fileId"> = { gender: "male" },
  fileName?: string,
): Promise<{ documentId: string; fileId: string }> {
  const fileId = await uploadFile(user, pdf, "pdf", fileName);
  const { createList } = await uploads();
  const documentId = await createList(user, { fileName, ...meta, fileId });
  if (!documentId) throw new Error("list not created");
  return { documentId, fileId };
}
