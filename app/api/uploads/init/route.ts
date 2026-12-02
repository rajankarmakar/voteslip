import { auth } from "@clerk/nextjs/server";
import { ipHash } from "@/lib/audit";
import { jsonError, jsonOk, readJson, sameOrigin } from "@/lib/http";
import { allow } from "@/lib/ratelimit";
import { createFileUpload } from "@/lib/uploads";
import { fileUploadInitSchema } from "@/lib/validation/upload";

/** A file into the gallery: reused when the user already has it, else a presigned PUT. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "forbidden");
  const { userId } = await auth();
  if (!userId) return jsonError(401, "unauthorized");

  const ip = await ipHash();
  if (!(await allow("uploadInit", userId, ip))) return jsonError(429, "rate_limited");

  const body = fileUploadInitSchema.safeParse(await readJson(req));
  if (!body.success) return jsonError(400, "invalid_request");

  try {
    return jsonOk(await createFileUpload(userId, body.data, ip), 201);
  } catch {
    return jsonError(500, "server_error");
  }
}
