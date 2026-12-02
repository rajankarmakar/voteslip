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
        navigateToApp={({ decorateUrl }) => goToApp(decorateUrl)}
        navigateToSignIn={() => router.push("/sign-in")}
        // Clerk wanted more than Google gave (not expected: Google is the only way in).
        navigateToSignUp={() => router.push("/sign-in")}
      />
    </>
  );
}
