import "server-only";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { userSettings } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { digitsFor, makeT, type Digits, type Lang } from "./index";

/**
 * The signed-in user's language, digit style and text, read once per request (the layout and
 * the page share it).
 */
export const getUi = cache(async (userId: string) => {
  const [row] = await withUser(userId, (tx) =>
    tx.select({ lang: userSettings.uiLang, digits: userSettings.digits }).from(userSettings).where(eq(userSettings.ownerId, userId)).limit(1),
  );
  const lang: Lang = row?.lang ?? "bn";
  const digits: Digits = digitsFor(lang, row?.digits ?? "bn");
  return { lang, digits, t: makeT(lang, digits) };
});
