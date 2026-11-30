import { z } from "zod";
import { SLIP_LAYOUTS } from "@/lib/slips/layout";

const optionalId = z
  .union([z.uuid(), z.literal("")])
  .optional()
  .transform((v) => v || null);

/** "এই ডিজাইন ব্যবহার করুন": layout + which candidate and format the slips use. */
export const slipDesignSchema = z
  .object({
    layout: z.enum(SLIP_LAYOUTS),
    candidateId: optionalId,
    formatId: optionalId,
  })
  .strict();

export type SlipDesignInput = z.infer<typeof slipDesignSchema>;
