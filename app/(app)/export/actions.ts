"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { ipHash } from "@/lib/audit";
import { getSlipDesign } from "@/lib/data/designs";
import { createExport } from "@/lib/data/export";
import { allow } from "@/lib/ratelimit";
import { exportFiltersSchema } from "@/lib/validation/export";

export type CreateExportState = { message: string } | null;

const FIELDS = ["ward", "area", "gender", "layout", "includeReview"] as const;

export async function createExportAction(_prev: CreateExportState, formData: FormData): Promise<CreateExportState> {
  const userId = await requireUser();
  const raw = Object.fromEntries(FIELDS.map((f) => [f, formData.get(f) ?? undefined]));
  const parsed = exportFiltersSchema.safeParse(raw);
  if (!parsed.success) return { message: "তথ্য সঠিক নয়।" };

  const ip = await ipHash();
  if (!(await allow("export", userId, ip))) return { message: "অনেকবার পিডিএফ তৈরি হয়েছে। কিছুক্ষণ পরে চেষ্টা করুন।" };

  const design = await getSlipDesign(userId);
  const created = await createExport(userId, parsed.data, design, ip);
  if (!created) return { message: "এই বাছাইয়ে কোনো ভোটার নেই।" };
  redirect(`/export/${created.id}`);
}
