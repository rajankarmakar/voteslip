"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { ipHash } from "@/lib/audit";
import { getSlipDesign } from "@/lib/data/designs";
import { createExport } from "@/lib/data/export";
import { allow } from "@/lib/ratelimit";
import { parsePressFilters } from "@/lib/validation/press";

export type PressFileState = { message: string } | null;

/** "প্রেস ফাইল তৈরি করুন": an export of every slip in the selection (both genders). */
export async function createPressFileAction(_prev: PressFileState, formData: FormData): Promise<PressFileState> {
  const userId = await requireUser();
  const design = await getSlipDesign(userId);
  const f = parsePressFilters(Object.fromEntries(formData), { layout: design.layout, paper: "A4" });

  const ip = await ipHash();
  if (!(await allow("export", userId, ip))) return { message: "অনেকবার পিডিএফ তৈরি হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।" };
  const created = await createExport(
    userId,
    { ward: f.ward, area: null, gender: "all", layout: f.layout, includeReview: false },
    design,
    ip,
  );
  if (!created) return { message: "এই বাছাইয়ে কোনো ভোটার নেই।" };
  redirect(`/export/${created.id}`);
}
