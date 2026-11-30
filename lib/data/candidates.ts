import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { candidates, imageUploads } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { deleteObject, presignGet } from "@/lib/r2";
import type { CandidateInput } from "@/lib/validation/candidates";

const IMAGE_URL_TTL = 300;

export type CandidateSummary = { id: string; name: string; position: string };

export type CandidateView = {
  id: string;
  position: string;
  name: string;
  symbolName: string | null;
  slogan: string | null;
  electionDate: string | null;
  /** Short-lived presigned GETs; the storage keys themselves never reach the browser. */
  photoUrl: string | null;
  symbolUrl: string | null;
};

export async function listCandidates(userId: string): Promise<CandidateSummary[]> {
  return withUser(userId, (tx) =>
    tx
      .select({ id: candidates.id, name: candidates.name, position: candidates.position })
      .from(candidates)
      .where(eq(candidates.ownerId, userId))
      .orderBy(desc(candidates.createdAt), desc(candidates.id))
      .limit(100),
  );
}

/** One candidate with image URLs; undefined for unknown ids and other users' ids alike. */
export async function getCandidate(userId: string, id: string): Promise<CandidateView | undefined> {
  const [row] = await withUser(userId, (tx) =>
    tx
      .select()
      .from(candidates)
      .where(and(eq(candidates.id, id), eq(candidates.ownerId, userId)))
      .limit(1),
  );
  if (!row) return undefined;
  const [photoUrl, symbolUrl] = await Promise.all([
    row.photoKey ? presignGet(row.photoKey, IMAGE_URL_TTL) : null,
    row.symbolKey ? presignGet(row.symbolKey, IMAGE_URL_TTL) : null,
  ]);
  return {
    id: row.id,
    position: row.position,
    name: row.name,
    symbolName: row.symbolName,
    slogan: row.slogan,
    electionDate: row.electionDate,
    photoUrl,
    symbolUrl,
  };
}

/** Create (no id) or update (own id). Returns the id, or null if the id isn't the caller's. */
export async function saveCandidate(userId: string, input: CandidateInput, ip?: string | null): Promise<string | null> {
  const { id, ...fields } = input;
  return withUser(userId, async (tx) => {
    if (id) {
      const [row] = await tx
        .update(candidates)
        .set(fields)
        .where(and(eq(candidates.id, id), eq(candidates.ownerId, userId)))
        .returning({ id: candidates.id });
      if (!row) return null;
      await audit(tx, userId, "candidate.update", "candidates", row.id, ip);
      return row.id;
    }
    const [row] = await tx
      .insert(candidates)
      .values({ ownerId: userId, ...fields })
      .returning({ id: candidates.id });
    await audit(tx, userId, "candidate.create", "candidates", row.id, ip);
    return row.id;
  });
}

/** Delete the row (pending upload rows cascade), then every stored image, pending ones included. */
export async function deleteCandidate(userId: string, id: string, ip?: string | null): Promise<boolean> {
  const keys = await withUser(userId, async (tx) => {
    const pending = await tx
      .select({ key: imageUploads.r2Key })
      .from(imageUploads)
      .where(and(eq(imageUploads.candidateId, id), eq(imageUploads.ownerId, userId)));
    const [row] = await tx
      .delete(candidates)
      .where(and(eq(candidates.id, id), eq(candidates.ownerId, userId)))
      .returning({ photo: candidates.photoKey, symbol: candidates.symbolKey, logo: candidates.logoKey });
    if (!row) return null;
    await audit(tx, userId, "candidate.delete", "candidates", id, ip);
    return [row.photo, row.symbol, row.logo, ...pending.map((p) => p.key)].filter((k): k is string => !!k);
  });
  if (!keys) return false;
  await Promise.all(keys.map(deleteObject));
  return true;
}

/**
 * Remove a candidate's photo or symbol: clear the key, then delete the stored file.
 * false for unknown ids, other users' ids, or nothing to remove.
 */
export async function removeCandidateImage(
  userId: string,
  candidateId: string,
  kind: "photo" | "symbol",
  ip?: string | null,
): Promise<boolean> {
  const column = kind === "photo" ? "photoKey" : "symbolKey";
  const key = await withUser(userId, async (tx) => {
    const [row] = await tx
      .select({ key: candidates[column] })
      .from(candidates)
      .where(and(eq(candidates.id, candidateId), eq(candidates.ownerId, userId)))
      .for("update")
      .limit(1);
    if (!row?.key) return null;
    await tx.update(candidates).set({ [column]: null }).where(and(eq(candidates.id, candidateId), eq(candidates.ownerId, userId)));
    await audit(tx, userId, `${kind}.remove`, "candidates", candidateId, ip);
    return row.key;
  });
  if (!key) return false;
  await deleteObject(key);
  return true;
}
