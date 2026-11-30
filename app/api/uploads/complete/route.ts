import { auth } from "@clerk/nextjs/server";
import { ipHash } from "@/lib/audit";
import { jsonError, jsonOk, readJson, sameOrigin } from "@/lib/http";
import { completeImageUpload, completePdfUpload } from "@/lib/uploads";
import { imageUploadCompleteSchema, uploadCompleteSchema } from "@/lib/validation/upload";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "forbidden");
  const { userId } = await auth();
  if (!userId) return jsonError(401, "unauthorized");

  const body = await readJson(req);
  const pdf = uploadCompleteSchema.safeParse(body);
  const image = pdf.success ? null : imageUploadCompleteSchema.safeParse(body);
  if (!pdf.success && !image?.success) return jsonError(400, "invalid_request");

  try {
    const ip = await ipHash();
    const r = pdf.success
      ? await completePdfUpload(userId, pdf.data.documentId, ip)
      : await completeImageUpload(userId, image!.data!.uploadId, ip);
    if (r.ok) return jsonOk({ ok: true });
    return r.reason === "not_found" ? jsonError(404, "not_found") : jsonError(422, "invalid_file");
  } catch {
    return jsonError(500, "server_error");
  }
}
