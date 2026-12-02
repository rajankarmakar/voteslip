"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/lib/i18n/client";
import type { UiLang } from "@/lib/validation/settings";
import { setLanguageAction } from "./actions";

const OPTIONS: { lang: UiLang; mark: string; name: string; sample: string }[] = [
  { lang: "bn", mark: "অ", name: "বাংলা", sample: "ড্যাশবোর্ড · মিডিয়া · তৈরি পিডিএফ" },
  { lang: "en", mark: "A", name: "English", sample: "Dashboard · Media · Generated PDFs" },
];

/** "ভাষা": the app's language, saved the moment one is picked. */
export function LanguagePicker({ initial }: { initial: UiLang }) {
  const router = useRouter();
  const t = useT();
  const [pending, start] = useTransition();
  const [lang, setLang] = useOptimistic(initial);

  function pick(next: UiLang) {
    if (next === lang) return;
    start(async () => {
      setLang(next);
      const r = await setLanguageAction(next).catch(() => null);
      if (r?.ok) router.refresh();
    });
  }

  return (
    <section className="card flex flex-col gap-4 !p-[22px]" aria-labelledby="h-lang">
      <div>
        <h2 id="h-lang" className="!mb-0 text-lg font-bold">
          {t.settings.language}
        </h2>
        <p className="sub text-[13px]">{t.settings.languageSub}</p>
      </div>
      <div role="group" aria-label={t.settings.appLanguage} className="flex flex-wrap gap-2.5">
        {OPTIONS.map((o) => {
          const on = lang === o.lang;
          return (
            <button
              key={o.lang}
              type="button"
              aria-pressed={on}
              disabled={pending}
              onClick={() => pick(o.lang)}
              className={`flex min-h-14 flex-[1_1_200px] items-center gap-3 rounded-[10px] bg-white text-left ${
                on ? "border-2 border-[var(--color-primary)] !bg-[var(--color-primary-tint)] px-[13px] py-[9px]" : "border border-[#c9c9c2] px-3.5 py-2.5 hover:border-[#8fa99a]"
              }`}
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--color-border)] bg-white font-bold">{o.mark}</span>
              <span className="flex flex-col">
                <span className="font-semibold">{o.name}</span>
                <span className="text-[13px] text-[var(--color-muted)]">{o.sample}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
