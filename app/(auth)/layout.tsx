import { I18nProvider } from "@/lib/i18n/client";
import { digitsFor } from "@/lib/i18n";
import { getGuestLang } from "@/lib/i18n/server";
import { LangSwitch } from "./LangSwitch";

// Signed-out screens (approved design: artifact 3Dcy6v6yeqGXJzkKeNAMaJ, boards Login, Signup,
// Reset): the বাংলা · English switch at the top right, the logo, then the page's card.
export default async function AuthLayout({ children }: LayoutProps<"/">) {
  const lang = await getGuestLang();
  return (
    <I18nProvider lang={lang} digits={digitsFor(lang, "bn")}>
      <div className="flex min-h-screen flex-1 flex-col">
        <div className="flex justify-end px-6 py-4">
          <LangSwitch />
        </div>
        <main className="flex flex-1 items-center justify-center px-4 pb-16 pt-6">
          <div className="flex w-full max-w-[420px] flex-col gap-5">{children}</div>
        </main>
      </div>
    </I18nProvider>
  );
}
