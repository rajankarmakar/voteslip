import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { UserButton } from "@clerk/nextjs";
import { requireAdminOrNotFound } from "@/lib/admin";
import { I18nProvider } from "@/lib/i18n/client";
import { getUi } from "@/lib/i18n/server";
import { AdminNav } from "./AdminNav";

// The super admin's shell: a dark sidebar beside the page (approved design: artifact
// AxYt5JpWNPhzvoFm31Whgo); on a phone the sidebar becomes a top bar. Anyone but the admin gets
// a plain 404. Each admin page and action still calls requireAdmin*() itself.
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const userId = await requireAdminOrNotFound();
  const { lang, digits, t } = await getUi(userId);
  const email = (await currentUser())?.primaryEmailAddress?.emailAddress ?? null;
  return (
    <I18nProvider lang={lang} digits={digits}>
      <div className="flex min-h-screen flex-col md:flex-row">
        <aside className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-[#16211c] px-3.5 py-3 text-[#dfe8e2] md:sticky md:top-0 md:h-dvh md:w-60 md:shrink-0 md:flex-col md:flex-nowrap md:items-stretch md:gap-5 md:overflow-y-auto md:py-6">
          <Link href="/admin" className="flex items-center gap-2.5 px-2.5 py-1 no-underline">
            <span className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-[9px] bg-[var(--color-primary)] text-white">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="5" y="3" width="14" height="18" rx="2" />
                <path d="M9 8h6M9 12h6M9 16h4" />
              </svg>
            </span>
            <span className="flex flex-col leading-tight">
              <span className="text-[17px] font-bold text-white">{t.common.brand}</span>
              <span className="text-[12px] text-[#a9bdb1]">{t.admin.title}</span>
            </span>
          </Link>
          <AdminNav />
          <div className="flex items-center gap-2.5 md:mt-auto md:border-t md:border-[#2d3b34] md:px-2.5 md:pt-4">
            <UserButton />
            <span className="hidden min-w-0 flex-col text-[13px] md:flex">
              {email && <span className="truncate font-semibold text-white">{email}</span>}
              <span className="text-[#a9bdb1]">{t.admin.onlyAdmin}</span>
            </span>
          </div>
        </aside>
        <main className="main min-w-0 flex-1 px-[clamp(16px,3vw,40px)] pb-12 pt-8">
          <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">{children}</div>
        </main>
      </div>
    </I18nProvider>
  );
}
