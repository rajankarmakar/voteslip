import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { slipFormats } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import type { FormatInput, FormatTextField } from "@/lib/validation/formats";

export type FormatSummary = { id: string; name: string; isActive: boolean };
export type FormatView = { id: string; name: string; isActive: boolean } & Record<FormatTextField, string | null>;

export async function listFormats(userId: string, activeOnly = false): Promise<FormatSummary[]> {
  const where = [eq(slipFormats.ownerId, userId)];
  if (activeOnly) where.push(eq(slipFormats.isActive, true));
  return withUser(userId, (tx) =>
    tx
      .select({ id: slipFormats.id, name: slipFormats.name, isActive: slipFormats.isActive })
      .from(slipFormats)
      .where(and(...where))
      .orderBy(desc(slipFormats.createdAt), desc(slipFormats.id))
      .limit(100),
  );
}

/** undefined for unknown ids and other users' ids alike. */
export async function getFormat(userId: string, id: string): Promise<FormatView | undefined> {
  const [row] = await withUser(userId, (tx) =>
    tx
      .select({
        id: slipFormats.id,
        name: slipFormats.name,
        isActive: slipFormats.isActive,
        header1: slipFormats.header1,
        header2: slipFormats.header2,
        body1: slipFormats.body1,
        body2: slipFormats.body2,
        body3: slipFormats.body3,
        footer1: slipFormats.footer1,
        footer2: slipFormats.footer2,
      })
      .from(slipFormats)
      .where(and(eq(slipFormats.id, id), eq(slipFormats.ownerId, userId)))
      .limit(1),
  );
  return row;
}

/** Create (no id) or update (own id). Returns the id, or null if the id isn't the caller's. */
export async function saveFormat(userId: string, input: FormatInput, ip?: string | null): Promise<string | null> {
  const { id, ...fields } = input;
  return withUser(userId, async (tx) => {
    if (id) {
      const [row] = await tx
        .update(slipFormats)
        .set(fields)
        .where(and(eq(slipFormats.id, id), eq(slipFormats.ownerId, userId)))
        .returning({ id: slipFormats.id });
      if (!row) return null;
      await audit(tx, userId, "format.update", "slip_formats", row.id, ip);
      return row.id;
    }
    const [row] = await tx
      .insert(slipFormats)
      .values({ ownerId: userId, ...fields })
      .returning({ id: slipFormats.id });
    await audit(tx, userId, "format.create", "slip_formats", row.id, ip);
    return row.id;
  });
}

export async function deleteFormat(userId: string, id: string, ip?: string | null): Promise<boolean> {
  return withUser(userId, async (tx) => {
    const [row] = await tx
      .delete(slipFormats)
      .where(and(eq(slipFormats.id, id), eq(slipFormats.ownerId, userId)))
      .returning({ id: slipFormats.id });
    if (!row) return false;
    await audit(tx, userId, "format.delete", "slip_formats", id, ip);
    return true;
  });
}
