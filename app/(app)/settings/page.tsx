import { requireUserOrNotFound } from "@/lib/auth";
import { getSettings } from "@/lib/data/settings";
import { DeleteAllData } from "./DeleteAllData";
import { SettingsForm } from "./SettingsForm";

// Design: design/screens/14-settings.html
export default async function SettingsPage() {
  const userId = await requireUserOrNotFound();
  const settings = await getSettings(userId);
  return (
    <>
      <div>
        <h1>সেটিংস</h1>
        <p className="sub">সাধারণ পছন্দ</p>
      </div>
      <SettingsForm initial={settings} />
      <DeleteAllData />
    </>
  );
}
