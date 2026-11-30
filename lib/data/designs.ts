import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { candidates, slipFormats, userSettings, voterDocuments, voters } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { isSlipLayout, type SlipLayout } from "@/lib/slips/layout";
import type { SerialMode } from "@/lib/slips/serial";
import type { SlipVoter } from "@/lib/slips/templates";
import { DEFAULT_SETTINGS } from "@/lib/validation/settings";
import type { SlipDesignInput } from "@/lib/validation/designs";

export type SlipDesign = {
  layout: SlipLayout;
  candidateId: string | null;
  formatId: string | null;
  digits: "bn" | "en";
  serialMode: SerialMode;
  serialStart: number;
};

export async function getSlipDesign(userId: string): Promise<SlipDesign> {
  const [row] = await withUser(userId, (tx) =>
    tx.select().from(userSettings).where(eq(userSettings.ownerId, userId)).limit(1),
  );
  return {
    layout: isSlipLayout(row?.defaultLayout) ? row.defaultLayout : DEFAULT_SETTINGS.defaultLayout,
    candidateId: row?.slipCandidateId ?? null,
    formatId: row?.slipFormatId ?? null,
    digits: row?.digits ?? DEFAULT_SETTINGS.digits,
    serialMode: row?.serialMode ?? DEFAULT_SETTINGS.serialMode,
    serialStart: row?.serialStart ?? DEFAULT_SETTINGS.serialStart,
  };
}

export type PreviewVoters = { voters: SlipVoter[]; wardNo: number | null; areaName: string | null };

/** First `n` voters of the user's most recent processed list, for the preview. null if none yet. */
export async function getPreviewVoters(userId: string, n: number): Promise<PreviewVoters | null> {
  return withUser(userId, async (tx) => {
    const [doc] = await tx
      .select({ id: voterDocuments.id, wardNo: voterDocuments.wardNo, areaName: voterDocuments.areaName })
      .from(voterDocuments)
      .where(and(eq(voterDocuments.ownerId, userId), inArray(voterDocuments.status, ["ocr_done", "reviewed"])))
      .orderBy(desc(voterDocuments.createdAt), desc(voterDocuments.id))
      .limit(1);
    if (!doc) return null;
    const rows = await tx
      .select({
        serialNo: voters.serialNo,
        name: voters.name,
        voterNo: voters.voterNo,
        father: voters.father,
        mother: voters.mother,
        address: voters.address,
      })
      .from(voters)
      .where(and(eq(voters.documentId, doc.id), eq(voters.ownerId, userId)))
      .orderBy(asc(voters.serialNo))
      .limit(n);
    return rows.length ? { voters: rows, wardNo: doc.wardNo, areaName: doc.areaName } : null;
  });
}

/**
 * Save the chosen design as the user's default. Candidate and format must be the
 * caller's own (checked here; the composite FKs enforce it again). false otherwise.
 */
export async function saveSlipDesign(userId: string, input: SlipDesignInput, ip?: string | null): Promise<boolean> {
  return withUser(userId, async (tx) => {
    if (input.candidateId) {
      const [c] = await tx
        .select({ id: candidates.id })
        .from(candidates)
        .where(and(eq(candidates.id, input.candidateId), eq(candidates.ownerId, userId)))
        .limit(1);
      if (!c) return false;
    }
    if (input.formatId) {
      const [f] = await tx
        .select({ id: slipFormats.id })
        .from(slipFormats)
        .where(and(eq(slipFormats.id, input.formatId), eq(slipFormats.ownerId, userId)))
        .limit(1);
      if (!f) return false;
    }
    const values = {
      defaultLayout: input.layout,
      slipCandidateId: input.candidateId,
      slipFormatId: input.formatId,
      updatedAt: new Date(),
    };
    await tx
      .insert(userSettings)
      .values({ ownerId: userId, ...values })
      .onConflictDoUpdate({ target: userSettings.ownerId, set: values });
    await audit(tx, userId, "design.update", "user_settings", undefined, ip);
    return true;
  });
}

/**
 * The candidate shown on the poster outside an export: the one saved on স্লিপ ডিজাইন,
 * otherwise the most recent one. null if the user has no candidate yet.
 */
export async function getPosterCandidate(
  userId: string,
): Promise<{ name: string; photoUrl: string | null; symbolUrl: string | null } | null> {
  const { getCandidate, listCandidates } = await import("@/lib/data/candidates");
  const design = await getSlipDesign(userId);
  const id = design.candidateId ?? (await listCandidates(userId))[0]?.id;
  const c = id ? await getCandidate(userId, id) : undefined;
  return c ? { name: c.name, photoUrl: c.photoUrl, symbolUrl: c.symbolUrl } : null;
}
