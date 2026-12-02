"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { makeT, type Digits, type Lang } from "./index";

const Ctx = createContext<{ lang: Lang; digits: Digits }>({ lang: "bn", digits: "bn" });

/** Set once by the signed-in layout from the user's saved language. */
export function I18nProvider({ lang, digits, children }: { lang: Lang; digits: Digits; children: ReactNode }) {
  const value = useMemo(() => ({ lang, digits }), [lang, digits]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The text of the user's language, for client components. */
export function useT() {
  const { lang, digits } = useContext(Ctx);
  return useMemo(() => makeT(lang, digits), [lang, digits]);
}

export function useLang() {
  return useContext(Ctx);
}
