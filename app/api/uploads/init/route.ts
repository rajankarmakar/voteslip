import { auth } from "@clerk/nextjs/server";
import { ipHash } from "@/lib/audit";
import { jsonError, jsonOk, readJson, sameOrigin } from "@/lib/http";
import { allow } from "@/lib/ratelimit";
import { createPdfUpload } from "@/lib/uploads";
import { pdfUploadInitSchema } from "@/lib/validation/upload";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "forbidden");
  const { userId } = await auth();
  if (!userId) return jsonError(401, "unauthorized");

  const ip = await ipHash();
  if (!(await allow("uploadInit", userId, ip))) return jsonError(429, "rate_limited");

  const body = await readJson(req);
  const pdf = pdfUploadInitSchema.safeParse(body);
  if (!pdf.success) return jsonError(400, "invalid_request");

  try {
    return jsonOk(await createPdfUpload(userId, pdf.data, ip), 201);
  } catch {
    return jsonError(500, "server_error");
  }
}
