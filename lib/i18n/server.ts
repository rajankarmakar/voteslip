import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { userSettings } from "@/lib/db/schema";
import { withUser } from "@/lib/db/tenant";
import { digitsFor, LANG_COOKIE, makeT, type Digits, type Lang } from "./index";

/** A visitor's language before signing in: the login screen's বাংলা · English switch (a cookie). */
export async function getGuestLang(): Promise<Lang> {
  return (await cookies()).get(LANG_COOKIE)?.value === "en" ? "en" : "bn";
}

/**
 * The signed-in user's language, digit style and text, read once per request (the layout and
 * the page share it).
 */
export const getUi = cache(async (userId: string) => {
  const [row] = await withUser(userId, (tx) =>
    tx.select({ lang: userSettings.uiLang, digits: userSettings.digits }).from(userSettings).where(eq(userSettings.ownerId, userId)).limit(1),
  );
  // No saved choice yet: keep the language picked on the login screen.
  const lang: Lang = row?.lang ?? (await getGuestLang());
  const digits: Digits = digitsFor(lang, row?.digits ?? "bn");
  return { lang, digits, t: makeT(lang, digits) };
});
