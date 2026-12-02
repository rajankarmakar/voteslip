"use client";

import { useRouter } from "next/navigation";
import { HandleSSOCallback } from "@clerk/nextjs";
import { useT } from "@/lib/i18n/client";
import { goToApp } from "../../ui";

// Back from Google: Clerk finishes the sign-in (or the sign-up, for a new Google account).
export default function SsoCallbackPage() {
  const router = useRouter();
  const t = useT();
  return (
    <>
      <p className="sub text-center" aria-live="polite">
        {t.auth.finishing}
      </p>
      <HandleSSOCallback
        navigateToApp={({ decorateUrl }) => goToApp(decorateUrl, router.push)}
        navigateToSignIn={() => router.push("/sign-in")}
        // A new Google account that still needs something (e.g. a username): the sign-up screen (PR 9).
        navigateToSignUp={() => router.push("/sign-up/continue")}
      />
    </>
  );
}
