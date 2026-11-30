"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { listGeo, type GeoOption } from "@/lib/data/geo";

const input = z
  .object({
    level: z.enum(["district", "upazila", "union"]),
    parentId: z.number().int().positive().max(1_000_000),
  })
  .strict();

/** Cascading select options (district ← division, upazila ← district, union ← upazila). */
export async function loadGeoChildren(raw: unknown): Promise<GeoOption[]> {
  await requireUser();
  const parsed = input.safeParse(raw);
  if (!parsed.success) return [];
  return listGeo(parsed.data.level, parsed.data.parentId);
}
