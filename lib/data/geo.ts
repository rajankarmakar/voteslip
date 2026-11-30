import "server-only";
import { asc, count, eq } from "drizzle-orm";
import { geoDistrict, geoDivision, geoUnion, geoUpazila } from "@/lib/db/schema";
import { withReadOnly } from "@/lib/db/tenant";

export type GeoLevel = "division" | "district" | "upazila" | "union";
export type GeoOption = { id: number; name: string };

/** Global, read-only reference data (no tenant scope). */
export async function listGeo(level: GeoLevel, parentId?: number): Promise<GeoOption[]> {
  return withReadOnly(async (tx) => {
    switch (level) {
      case "division":
        return tx.select({ id: geoDivision.id, name: geoDivision.nameBn }).from(geoDivision).orderBy(asc(geoDivision.nameBn));
      case "district":
        if (!parentId) return [];
        return tx
          .select({ id: geoDistrict.id, name: geoDistrict.nameBn })
          .from(geoDistrict)
          .where(eq(geoDistrict.divisionId, parentId))
          .orderBy(asc(geoDistrict.nameBn));
      case "upazila":
        if (!parentId) return [];
        return tx
          .select({ id: geoUpazila.id, name: geoUpazila.nameBn })
          .from(geoUpazila)
          .where(eq(geoUpazila.districtId, parentId))
          .orderBy(asc(geoUpazila.nameBn));
      case "union":
        if (!parentId) return [];
        return tx
          .select({ id: geoUnion.id, name: geoUnion.nameBn })
          .from(geoUnion)
          .where(eq(geoUnion.upazilaId, parentId))
          .orderBy(asc(geoUnion.nameBn));
    }
  });
}

export async function hasGeoData(): Promise<boolean> {
  const [r] = await withReadOnly((tx) => tx.select({ n: count() }).from(geoDivision));
  return r.n > 0;
}
