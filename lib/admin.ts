import "server-only";
import { notFound } from "next/navigation";
import { requireUser, requireUserOrNotFound, UnauthorizedError } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/data/admin";

// The super admin's access check. Every admin page AND every admin action calls one of these
// first; the /admin layout calling it too is only for the shell.

export { isSuperAdmin };

/** For admin pages: anyone else (signed out included) gets a plain 404, no hint that /admin exists. */
export async function requireAdminOrNotFound(): Promise<string> {
  const userId = await requireUserOrNotFound();
  if (!(await isSuperAdmin(userId))) notFound();
  return userId;
}

/** For admin Server Actions: anyone else is refused. */
export async function requireAdmin(): Promise<string> {
  const userId = await requireUser();
  if (!(await isSuperAdmin(userId))) throw new UnauthorizedError();
  return userId;
}
