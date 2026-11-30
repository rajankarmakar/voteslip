import "server-only";
import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";

export class UnauthorizedError extends Error {
  constructor() {
    super("Unauthorized");
    this.name = "UnauthorizedError";
  }
}

/**
 * Layer 1 of authorization (spec §7). Call FIRST in every Server Action,
 * route handler and data function. Returns the Clerk user id, which is the
 * only source of `owner_id` — never trust one sent by the client.
 */
export async function requireUser(): Promise<string> {
  const { userId } = await auth();
  if (!userId) throw new UnauthorizedError();
  return userId;
}

/** For pages: unauthenticated visitors see 404 instead of any hint of data. */
export async function requireUserOrNotFound(): Promise<string> {
  const { userId } = await auth();
  if (!userId) notFound();
  return userId;
}
