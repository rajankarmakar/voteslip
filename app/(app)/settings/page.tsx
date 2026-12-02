import Link from "next/link";
import { requireUserOrNotFound } from "@/lib/auth";
import { getSettings } from "@/lib/data/settings";
import { DeleteAllData } from "./DeleteAllData";
import { SettingsForm } from "./SettingsForm";

export default async function SettingsPage() {
  const userId = await requireUserOrNotFound();
  const settings = await getSettings(userId);
  return (
    <>
      <div>
        <Link href="/" className="text-[14px]">
          ← মূল পাতায় ফিরুন
        </Link>
        <h1 className="mt-2">সেটিংস</h1>
        <p className="sub">সাধারণ পছন্দ; স্লিপের লেখা মূল পাতা থেকেও বদলানো যায়</p>
      </div>
      <SettingsForm initial={settings} />
      <DeleteAllData />
    </>
  );
}
