import { currentUser } from "@clerk/nextjs/server";
import { requireUserOrNotFound } from "@/lib/auth";
import { getProfile } from "@/lib/data/settings";
import { DeleteAllData } from "./DeleteAllData";
import { LanguagePicker } from "./LanguagePicker";
import { ProfileForm } from "./ProfileForm";

// "সেটিংস" (approved design: artifact 3Dcy6v6yeqGXJzkKeNAMaJ, board Settings): three cards,
// no sub-menu. The slip text is typed on the Dashboard; digits, OCR language and retention
// keep their saved values and defaults but are no longer shown.
export default async function SettingsPage() {
  const userId = await requireUserOrNotFound();
  const [{ uiLang, ...profile }, user] = await Promise.all([getProfile(userId), currentUser()]);
  const email = user?.primaryEmailAddress?.emailAddress ?? user?.emailAddresses[0]?.emailAddress ?? null;
  return (
    <div className="flex max-w-[760px] flex-col gap-5">
      <div>
        <h1>সেটিংস</h1>
        <p className="sub">প্রোফাইল, ভাষা ও আপনার ডেটা</p>
      </div>
      <ProfileForm initial={profile} email={email} />
      <LanguagePicker initial={uiLang} />
      <DeleteAllData />
    </div>
  );
}
