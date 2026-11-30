import "server-only";
import { eq } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { companyProfile } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { deleteObject, presignGet } from "@/lib/r2";
import type { CompanyInput } from "@/lib/validation/company";

export type CompanyView = CompanyInput & {
  /** Short-lived presigned GET; the storage key never reaches the browser. */
  logoUrl: string | null;
};

export async function getCompany(userId: string): Promise<CompanyView> {
  const [row] = await withUser(userId, (tx) =>
    tx.select().from(companyProfile).where(eq(companyProfile.ownerId, userId)).limit(1),
  );
  return {
    name: row?.name ?? null,
    address: row?.address ?? null,
    mobile: row?.mobile ?? null,
    logoUrl: row?.logoKey ? await presignGet(row.logoKey, 300) : null,
  };
}

/** Upsert the text fields; the logo is set only by a verified upload (lib/uploads.ts). */
export async function saveCompany(userId: string, input: CompanyInput, ip?: string | null) {
  await withUser(userId, async (tx) => {
    const values = { ...input, updatedAt: new Date() };
    await tx
      .insert(companyProfile)
      .values({ ownerId: userId, ...values })
      .onConflictDoUpdate({ target: companyProfile.ownerId, set: values });
    await audit(tx, userId, "company.update", "company_profile", undefined, ip);
  });
}

export async function removeLogo(userId: string, ip?: string | null): Promise<boolean> {
  const key = await withUser(userId, async (tx) => {
    const [row] = await tx
      .select({ key: companyProfile.logoKey })
      .from(companyProfile)
      .where(eq(companyProfile.ownerId, userId))
      .for("update")
      .limit(1);
    if (!row?.key) return null;
    await tx.update(companyProfile).set({ logoKey: null, updatedAt: new Date() }).where(eq(companyProfile.ownerId, userId));
    await audit(tx, userId, "logo.remove", "company_profile", undefined, ip);
    return row.key;
  });
  if (!key) return false;
  await deleteObject(key);
  return true;
}
