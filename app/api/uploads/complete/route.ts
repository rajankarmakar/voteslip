import { auth } from "@clerk/nextjs/server";
import { ipHash } from "@/lib/audit";
import { jsonError, jsonOk, readJson, sameOrigin } from "@/lib/http";
import { completeFileUpload } from "@/lib/uploads";
import { fileUploadCompleteSchema } from "@/lib/validation/upload";

/** Check the uploaded bytes; returns the gallery file's id (an older copy's, if the same). */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "forbidden");
  const { userId } = await auth();
  if (!userId) return jsonError(401, "unauthorized");

  const body = fileUploadCompleteSchema.safeParse(await readJson(req));
  if (!body.success) return jsonError(400, "invalid_request");

  try {
    const r = await completeFileUpload(userId, body.data.fileId, await ipHash());
    if (r.ok) return jsonOk({ fileId: r.fileId });
    return r.reason === "not_found" ? jsonError(404, "not_found") : jsonError(422, "invalid_file");
  } catch {
    return jsonError(500, "server_error");
  }
}
