"use client";

import { useRouter } from "next/navigation";
import { LANG_COOKIE, type Lang } from "@/lib/i18n";
import { useLang, useT } from "@/lib/i18n/client";

function saveLang(lang: Lang) {
  document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax`;
}

/** বাংলা · English, before signing in: kept in a cookie for a year; the page re-renders in it. */
export function LangSwitch() {
  const router = useRouter();
  const t = useT();
  const { lang } = useLang();
  const pick = (next: Lang) => {
    if (next === lang) return;
    saveLang(next);
    router.refresh();
  };
  const item = (l: Lang, label: string) =>
    l === lang ? (
      <span aria-current="true" className="font-semibold text-[var(--color-ink)]">
        {label}
      </span>
    ) : (
      <button type="button" lang={l} className="font-medium text-[var(--color-primary)] underline-offset-2 hover:underline" onClick={() => pick(l)}>
        {label}
      </button>
    );
  return (
    <nav aria-label={t.auth.langSwitch} className="flex items-center gap-1.5 text-[14px] text-[var(--color-muted)]">
      {item("bn", "বাংলা")} · {item("en", "English")}
    </nav>
  );
}
