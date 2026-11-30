import { auth } from "@clerk/nextjs/server";
import { ipHash } from "@/lib/audit";
import { jsonError, jsonOk, readJson, sameOrigin } from "@/lib/http";
import { completePdfUpload } from "@/lib/uploads";
import { uploadCompleteSchema } from "@/lib/validation/upload";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "forbidden");
  const { userId } = await auth();
  if (!userId) return jsonError(401, "unauthorized");

  const parsed = uploadCompleteSchema.safeParse(await readJson(req));
  if (!parsed.success) return jsonError(400, "invalid_request");

  try {
    const r = await completePdfUpload(userId, parsed.data.documentId, await ipHash());
    if (r.ok) return jsonOk({ ok: true });
    return r.reason === "not_found" ? jsonError(404, "not_found") : jsonError(422, "invalid_file");
  } catch {
    return jsonError(500, "server_error");
  }
}
