import { currentUser } from "@clerk/nextjs/server";
import { requireUserOrNotFound } from "@/lib/auth";
import { getProfile } from "@/lib/data/settings";
import { getUi } from "@/lib/i18n/server";
import { DeleteAllData } from "./DeleteAllData";
import { LanguagePicker } from "./LanguagePicker";
import { ProfileForm } from "./ProfileForm";

// "সেটিংস" (approved design: artifact 3Dcy6v6yeqGXJzkKeNAMaJ, board Settings): three cards,
// no sub-menu. The slip text is typed on the Dashboard; digits, OCR language and retention
// keep their saved values and defaults but are no longer shown.
export default async function SettingsPage() {
  const userId = await requireUserOrNotFound();
  const [{ uiLang, ...profile }, user, { t }] = await Promise.all([getProfile(userId), currentUser(), getUi(userId)]);
  const email = user?.primaryEmailAddress?.emailAddress ?? user?.emailAddresses[0]?.emailAddress ?? null;
  // Until a name is saved here: the one typed at sign-up, or the Google account's.
  const signUpName = user?.unsafeMetadata?.fullName;
  const clerkName = (typeof signUpName === "string" && signUpName.trim()) || [user?.firstName, user?.lastName].filter(Boolean).join(" ") || null;
  const named = { ...profile, fullName: profile.fullName || clerkName?.slice(0, 100) || null };
  return (
    <div className="flex max-w-[760px] flex-col gap-5">
      <div>
        <h1>{t.settings.title}</h1>
        <p className="sub">{t.settings.sub}</p>
      </div>
      <ProfileForm initial={named} email={email} />
      <LanguagePicker initial={uiLang} />
      <DeleteAllData />
    </div>
  );
}
