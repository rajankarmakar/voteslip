import Link from "next/link";
import type { Dict } from "@/lib/i18n";

/** প্রোফাইল | সাবস্ক্রিপশন, under the Settings title (design board UserAccount). */
export function SettingsTabs({ active, t }: { active: "profile" | "subscription"; t: Dict }) {
  const tab = (on: boolean) =>
    `inline-flex min-h-11 items-center border-b-2 no-underline ${on ? "border-[var(--color-primary)] font-semibold text-[var(--color-primary)]" : "border-transparent text-[var(--color-muted)]"}`;
  return (
    <nav aria-label={t.settings.title} className="flex gap-[22px] border-b border-[var(--color-border)]">
      <Link href="/settings" className={tab(active === "profile")} aria-current={active === "profile" ? "page" : undefined}>
        {t.account.tabProfile}
      </Link>
      <Link href="/settings/subscription" className={tab(active === "subscription")} aria-current={active === "subscription" ? "page" : undefined}>
        {t.account.tabSubscription}
      </Link>
    </nav>
  );
}
