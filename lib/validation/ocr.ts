import { z } from "zod";

// Scan output comes from the browser and is UNTRUSTED (spec §7): validated exactly like typed
// input. It carries box positions and serials only: no voter text is accepted at all (.strict()).

const fraction = z.number().min(0).max(1);

export const scannedBoxSchema = z
  .object({
    /** from the box's position (1, 2, 3 …) */
    serialNo: z.number().int().min(1).max(1_000_000),
    /** read by OCR on the box, for the order check; null if unreadable */
    readSerial: z.number().int().min(1).max(1_000_000).nullable(),
    /** a "মাইগ্রেট হয়েছে" box (no voter): checked for order, never printed */
    migrated: z.boolean().default(false),
    bbox: z
      .object({ x: fraction, y: fraction, w: fraction.refine((v) => v > 0), h: fraction.refine((v) => v > 0) })
      .strict()
      .refine((b) => b.x + b.w <= 1 + 1e-9 && b.y + b.h <= 1 + 1e-9, "box outside the page"),
  })
  .strict();

export const saveOcrPageSchema = z
  .object({
    documentId: z.uuid(),
    pageNo: z.number().int().min(1).max(2000),
    voters: z.array(scannedBoxSchema).max(60),
  })
  .strict()
  .refine((p) => new Set(p.voters.map((v) => v.serialNo)).size === p.voters.length, "duplicate serials");

export type SaveOcrPage = z.infer<typeof saveOcrPageSchema>;

export const finishOcrSchema = z
  .object({
    documentId: z.uuid(),
    pageCount: z.number().int().min(1).max(2000),
    expectedCount: z.number().int().min(0).max(1_000_000).nullable(),
    /** pages whose box layout looked wrong: any listed page fails the list */
    suspiciousPages: z.array(z.number().int().min(1).max(2000)).max(2000),
  })
  .strict();

export type FinishOcr = z.infer<typeof finishOcrSchema>;
