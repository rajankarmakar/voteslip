import "server-only";
import { audit } from "@/lib/audit";
import { candidates, companyProfile, exportLog, imageUploads, slipFormats, userSettings, voterDocuments } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { deletePrefix } from "@/lib/r2";

/** Clerk user ids are `user_<base62>`; storage keys are built from them. */
export const USER_ID_RE = /^[A-Za-z0-9_]{1,128}$/;

/**
 * "Delete all my data" and Clerk `user.deleted` (spec §7, §15 #16): every tenant row
 * of this user, then everything under the storage prefix `u/<id>/`.
 * Idempotent: running it again (e.g. a webhook retry) is harmless.
 * audit_log is append-only and keeps ids and actions only (no voter data).
 */
export async function deleteAllUserData(userId: string, ip?: string | null, reason = "user") {
  if (!USER_ID_RE.test(userId)) throw new Error("invalid user id");
  await withUser(userId, async (tx) => {
    await tx.delete(voterDocuments); // voters cascade
    await tx.delete(candidates); // pending photo/symbol uploads cascade
    await tx.delete(imageUploads); // pending logo uploads (no candidate)
    await tx.delete(slipFormats);
    await tx.delete(exportLog);
    await tx.delete(userSettings);
    await tx.delete(companyProfile);
    await audit(tx, userId, `account.data_deleted.${reason}`, undefined, undefined, ip);
  });
  // Rows first: if storage fails the caller errors and a retry finishes the job.
  await deletePrefix(`u/${userId}/`);
}
