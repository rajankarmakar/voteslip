import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { UserButton } from "@clerk/nextjs";
import { AppNav } from "@/components/AppNav";
import { isSuperAdmin } from "@/lib/admin";
import { getEntitlement } from "@/lib/data/plan";
import { SidebarPlan } from "./plan/PlanCard";
import { I18nProvider } from "@/lib/i18n/client";
import { getUi } from "@/lib/i18n/server";

// Signed-in shell: left sidebar over the page (approved design: artifact 3Dcy6v6yeqGXJzkKeNAMaJ);
// on a phone the sidebar becomes a top bar. On wider screens the sidebar stays put while the page
// scrolls, so Settings and the account at its foot are always in view. Each page and Server Action still calls
// requireUser() itself; this check only avoids rendering the shell for signed-out visitors.
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");
  const [{ lang, digits, t }, isAdmin, plan] = await Promise.all([getUi(userId), isSuperAdmin(userId), getEntitlement(userId)]);
  return (
    <I18nProvider lang={lang} digits={digits}>
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--color-border)] bg-white px-3.5 py-3 md:sticky md:top-0 md:h-dvh md:w-60 md:shrink-0 md:flex-col md:flex-nowrap md:items-stretch md:gap-6 md:overflow-y-auto md:border-b-0 md:border-r md:py-5">
        <Link href="/" className="flex items-center gap-2.5 px-2 py-1 text-[var(--color-ink)] no-underline">
          <span className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-[9px] bg-[var(--color-primary)]">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="4" y="3" width="16" height="18" rx="2" />
              <path d="M8 8h8M8 12h8M8 16h5" />
            </svg>
          </span>
          <span className="text-[19px] font-bold">{t.common.brand}</span>
        </Link>
        <AppNav
          isAdmin={isAdmin}
          plan={<SidebarPlan e={plan} t={t} />}
          account={
            <span className="flex items-center gap-2.5">
              <UserButton />
              <span className="hidden text-[14px] text-[var(--color-muted)] md:inline">{t.common.account}</span>
            </span>
          }
        />
      </aside>
      <main className="main min-w-0 flex-1 px-[clamp(16px,3vw,40px)] pb-12 pt-7">
        <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6">{children}</div>
      </main>
    </div>
    </I18nProvider>
  );
}
