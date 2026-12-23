"use server";

import type { SettingsValues } from "./settings/SettingsForm";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { ipHash } from "@/lib/audit";
import { saveAppSettings } from "@/lib/data/admin-settings";
import { activatePlan, cancelPlan, clerkAccount, setSuspended } from "@/lib/data/admin-user";
import { allow } from "@/lib/ratelimit";
import { activateSchema, appSettingsSchema, suspendSchema, targetSchema } from "@/lib/validation/admin";

// The super admin's changes to one user. Each one: the admin check, the input checked, the
// target a real Clerk account, then the change with its timeline event and audit row.

type Failure = "invalid_request" | "rate_limited" | "not_found" | "nothing_to_do";
type Result = { ok: true } | { ok: false; error: Failure };

async function start(raw: unknown): Promise<{ adminId: string; ip: string | null } | { error: Failure }> {
  const adminId = await requireAdmin();
  const target = targetSchema.safeParse({ userId: (raw as { userId?: unknown } | null)?.userId });
  if (!target.success) return { error: "invalid_request" };
  const ip = await ipHash();
  if (!(await allow("settings", adminId, ip))) return { error: "rate_limited" };
  if (!(await clerkAccount(target.data.userId))) return { error: "not_found" };
  return { adminId, ip };
}

function done(userId: string): Result {
  revalidatePath(`/admin/users/${userId}`);
  revalidatePath("/admin");
  return { ok: true };
}

/** Record an offline payment: activate, or renew from when the current plan ends. */
export async function activateAction(raw: unknown): Promise<Result> {
  const p = activateSchema.safeParse(raw);
  const s = await start(raw);
  if ("error" in s) return { ok: false, error: s.error };
  if (!p.success) return { ok: false, error: "invalid_request" };
  await activatePlan(s.adminId, p.data, s.ip);
  return done(p.data.userId);
}

/** Cancel the running plan (and any renewal queued after it): free plan from now. */
export async function cancelAction(raw: unknown): Promise<Result> {
  const p = targetSchema.safeParse(raw);
  const s = await start(raw);
  if ("error" in s) return { ok: false, error: s.error };
  if (!p.success) return { ok: false, error: "invalid_request" };
  if ((await cancelPlan(s.adminId, p.data.userId, s.ip)) === 0) return { ok: false, error: "nothing_to_do" };
  return done(p.data.userId);
}

/** Suspend, with the reason the user sees: they keep their lists but can't make PDFs. */
export async function suspendAction(raw: unknown): Promise<Result> {
  const p = suspendSchema.safeParse(raw);
  const s = await start(raw);
  if ("error" in s) return { ok: false, error: s.error };
  if (!p.success) return { ok: false, error: "invalid_request" };
  if (!(await setSuspended(s.adminId, p.data.userId, true, p.data.reason, s.ip))) return { ok: false, error: "nothing_to_do" };
  return done(p.data.userId);
}

export async function unsuspendAction(raw: unknown): Promise<Result> {
  const p = targetSchema.safeParse(raw);
  const s = await start(raw);
  if ("error" in s) return { ok: false, error: s.error };
  if (!p.success) return { ok: false, error: "invalid_request" };
  if (!(await setSuspended(s.adminId, p.data.userId, false, null, s.ip))) return { ok: false, error: "nothing_to_do" };
  return done(p.data.userId);
}

/** Prices and payment numbers. Returns whether anything changed (each save is logged). */
export async function saveSettingsAction(
  raw: unknown,
): Promise<{ ok: true; changed: boolean; values: SettingsValues } | { ok: false; error: "invalid_request" | "rate_limited" }> {
  const adminId = await requireAdmin();
  const p = appSettingsSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "invalid_request" };
  const ip = await ipHash();
  if (!(await allow("settings", adminId, ip))) return { ok: false, error: "rate_limited" };
  const changed = await saveAppSettings(adminId, p.data, ip);
  if (changed.length) {
    revalidatePath("/admin/settings");
    revalidatePath("/admin/activity");
  }
  // what was stored, as the form shows it (e.g. "+880 1700-000000" is kept as 01700000000)
  const d = p.data;
  const values: SettingsValues = {
    price6mBdt: d.price6mBdt?.toString() ?? "",
    price12mBdt: d.price12mBdt?.toString() ?? "",
    bkashNumber: d.bkashNumber ?? "",
    contactPhone: d.contactPhone ?? "",
    paymentNote: d.paymentNote ?? "",
  };
  return { ok: true, changed: changed.length > 0, values };
}
