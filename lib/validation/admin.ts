import { z } from "zod";
import { PAYMENT_METHODS, PLANS } from "@/lib/db/schema";
import { cleanText, toAsciiDigits } from "@/lib/text";

// What the super admin's user page sends. A Clerk user id is checked against Clerk too.

export const userIdSchema = z.string().regex(/^[A-Za-z0-9_]{1,128}$/);

const optional = (max: number) =>
  z
    .string()
    .optional()
    .transform((s) => cleanText(s ?? ""))
    .pipe(z.string().max(max))
    .transform((s) => s || null);

/** Activate or renew after an offline payment. The amount may be typed with Bangla digits or commas. */
export const activateSchema = z
  .object({
    userId: userIdSchema,
    plan: z.enum(PLANS),
    method: z.enum(PAYMENT_METHODS),
    amountBdt: z
      .union([z.string(), z.number()])
      .transform((v) => toAsciiDigits(String(v)).replace(/[,\s৳]/g, ""))
      .pipe(z.string().regex(/^[0-9]{1,7}$/))
      .transform(Number)
      .pipe(z.number().int().min(0).max(1_000_000)),
    reference: optional(64),
    note: optional(300),
  })
  .strict();
export type ActivateInput = z.infer<typeof activateSchema>;

export const suspendSchema = z
  .object({
    userId: userIdSchema,
    reason: z
      .string()
      .transform((s) => cleanText(s))
      .pipe(z.string().min(1).max(300)),
  })
  .strict();

export const targetSchema = z.object({ userId: userIdSchema }).strict();

/** An amount in taka, or nothing (not set yet). Bangla digits, commas and ৳ are fine. */
const price = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((v) => toAsciiDigits(String(v ?? "")).replace(/[,\s৳]/g, ""))
  .pipe(z.union([z.literal(""), z.string().regex(/^[0-9]{1,7}$/)]))
  .transform((s) => (s === "" ? null : Number(s)))
  .pipe(z.number().int().min(0).max(1_000_000).nullable());

/** A phone number typed any way (Bangla digits, spaces, dashes, +88): plain digits, or nothing. */
const phone = (re: RegExp) =>
  z
    .string()
    .optional()
    .transform((s) => toAsciiDigits(s ?? "").replace(/[\s\-().]/g, ""))
    .pipe(z.union([z.literal(""), z.string().regex(re)]))
    .transform((s) => s || null);

/** Prices and payment numbers (the Upgrade page shows them). Empty = not set. */
export const appSettingsSchema = z
  .object({
    price6mBdt: price,
    price12mBdt: price,
    // a bKash personal or merchant number, 01XXXXXXXXX (a +88 prefix is dropped)
    bkashNumber: z
      .string()
      .optional()
      .transform((s) => toAsciiDigits(s ?? "").replace(/[\s\-().]/g, "").replace(/^\+?88(?=01)/, ""))
      .pipe(z.union([z.literal(""), z.string().regex(/^01[3-9][0-9]{8}$/)]))
      .transform((s) => s || null),
    contactPhone: phone(/^\+?[0-9]{6,15}$/),
    paymentNote: optional(500),
  })
  .strict();
export type AppSettingsInput = z.infer<typeof appSettingsSchema>;
