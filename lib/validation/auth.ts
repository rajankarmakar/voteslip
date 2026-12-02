// Sign-up rules checked in the browser before Clerk is asked (Clerk checks again).

/** English lowercase letters, digits and _, 4–32 characters (the sign-up hint says so). */
export const USERNAME_RE = /^[a-z0-9_]{4,32}$/;

export const isUsername = (v: string) => USERNAME_RE.test(v);

export const MIN_PASSWORD = 8;

export type Strength = 0 | 1 | 2 | 3 | 4;

/**
 * How strong a new password looks, for the 4-bar meter: 0 empty, 1 too short, 2 long enough,
 * then one more for a digit, a symbol, and 12+ characters (at most 4).
 */
export function passwordStrength(pw: string): Strength {
  if (!pw) return 0;
  if (pw.length < MIN_PASSWORD) return 1;
  const extra = Number(/[0-9]/.test(pw)) + Number(/[^A-Za-z0-9]/.test(pw)) + Number(pw.length >= 12);
  return Math.min(4, 2 + extra) as Strength;
}

/** The six-digit email code, from whatever was typed or pasted (spaces, Bangla digits). */
export function cleanCode(v: string): string {
  return v
    .replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6))
    .replace(/\D/g, "")
    .slice(0, 6);
}
