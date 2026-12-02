"use client";

import { useState } from "react";
import { useSignIn } from "@clerk/nextjs";
import { useT } from "@/lib/i18n/client";
import { AuthCard, Brand, enterIfSignedIn, ErrorAlert, GoogleButton } from "../ui";

// Google is the only way in. A Google account that is new here gets its account made on the
// way back (Clerk turns the sign-in into a sign-up), so there is no separate sign-up form.
export function SignInForm() {
  const { signIn, fetchStatus } = useSignIn();
  const t = useT();
  const [error, setError] = useState<string | null>(null);

  async function google() {
    setError(null);
    const { error: e } = await signIn.sso({
      strategy: "oauth_google",
      redirectCallbackUrl: "/sign-in/sso-callback",
      redirectUrl: "/",
    });
    if (e && !enterIfSignedIn(e)) setError(t.auth.googleFailed);
  }

  return (
    <>
      <Brand />
      <AuthCard title={t.auth.signInTitle} sub={t.auth.signInSub}>
        {error && <ErrorAlert>{error}</ErrorAlert>}
        <GoogleButton onClick={google} disabled={fetchStatus === "fetching"} />
        <p className="text-center text-[13px] text-[var(--color-muted)]">{t.auth.newHere}</p>
      </AuthCard>
    </>
  );
}
