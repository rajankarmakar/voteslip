"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSignIn } from "@clerk/nextjs";
import { useT } from "@/lib/i18n/client";
import { AuthCard, Brand, clerkCode, ErrorAlert, GoogleButton, goToApp, OrLine, PasswordInput } from "../ui";

// Clerk error codes we explain in our own words; anything else gets the general message.
const WRONG = new Set(["form_identifier_not_found", "form_password_incorrect", "form_param_format_invalid", "form_password_pwned"]);

export function SignInForm() {
  const { signIn, fetchStatus } = useSignIn();
  const router = useRouter();
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const busy = fetchStatus === "fetching";

  const explain = (code: string) =>
    WRONG.has(code)
      ? t.auth.wrongCredentials
      : code === "user_locked"
        ? t.auth.locked
        : code === "strategy_for_user_invalid"
          ? t.auth.noPassword
          : t.auth.failed;

  async function finish() {
    await signIn.finalize({
      navigate: ({ decorateUrl }) => goToApp(decorateUrl, router.push),
    });
  }

  async function submit(form: FormData) {
    setError(null);
    const identifier = String(form.get("identifier") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (!identifier || !password) return setError(t.auth.fillBoth);
    const { error: e } = await signIn.password({ identifier, password });
    if (e) return setError(explain(clerkCode(e)));
    if (signIn.status === "complete") return finish();
    if (signIn.status === "needs_client_trust") {
      // A new device: Clerk asks for a code sent to the account's email.
      const { error: sendError } = await signIn.mfa.sendEmailCode();
      if (sendError) setError(t.auth.failed);
      return;
    }
    setError(t.auth.failed);
  }

  async function google() {
    setError(null);
    const { error: e } = await signIn.sso({
      strategy: "oauth_google",
      redirectCallbackUrl: "/sign-in/sso-callback",
      redirectUrl: "/",
    });
    if (e) setError(t.auth.googleFailed);
  }

  async function verify(form: FormData) {
    setError(null);
    const code = String(form.get("code") ?? "").replace(/\s/g, "");
    const { error: e } = await signIn.mfa.verifyEmailCode({ code });
    if (e) return setError(t.auth.wrongCode);
    if (signIn.status === "complete") return finish();
    setError(t.auth.failed);
  }

  if (signIn.status === "needs_client_trust") {
    const factor = signIn.supportedSecondFactors?.find((f) => f.strategy === "email_code") as { safeIdentifier?: string } | undefined;
    return (
      <>
        <Brand />
        <AuthCard title={t.auth.verifyTitle} sub={t.auth.verifySub(factor?.safeIdentifier ?? t.auth.yourEmail)}>
          {error && <ErrorAlert>{error}</ErrorAlert>}
          <form action={verify} className="flex flex-col gap-3.5">
            <label className="lbl">
              {t.auth.code}
              <input
                className="in text-center text-xl tracking-[0.4em]"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                autoFocus
              />
            </label>
            <button type="submit" className="btn w-full !min-h-12" disabled={busy}>
              {busy ? t.common.wait : t.auth.verify}
            </button>
          </form>
          <div className="flex justify-between text-[14px]">
            <button type="button" className="font-medium text-[var(--color-primary)] hover:underline" onClick={() => signIn.mfa.sendEmailCode()} disabled={busy}>
              {t.auth.resend}
            </button>
            <button
              type="button"
              className="text-[var(--color-muted)] hover:underline"
              onClick={() => {
                setError(null);
                signIn.reset();
              }}
            >
              {t.auth.startOver}
            </button>
          </div>
        </AuthCard>
      </>
    );
  }

  return (
    <>
      <Brand />
      <AuthCard title={t.auth.signInTitle} sub={t.auth.signInSub}>
        <GoogleButton onClick={google} disabled={busy} />
        <OrLine />
        {error && <ErrorAlert>{error}</ErrorAlert>}
        <form action={submit} className="flex flex-col gap-3.5">
          <label className="lbl">
            {t.auth.identifier}
            <input
              className="in"
              type="text"
              name="identifier"
              autoComplete="username"
              placeholder={t.auth.identifierPlaceholder}
              required
              maxLength={254}
              autoCapitalize="none"
              spellCheck={false}
            />
          </label>
          <div className="flex flex-col gap-1.5">
            <PasswordInput name="password" autoComplete="current-password" label={t.auth.password} />
            <Link href="/reset-password" className="self-end text-[14px] font-medium">
              {t.auth.forgot}
            </Link>
          </div>
          <button type="submit" className="btn w-full !min-h-12" disabled={busy}>
            {busy ? t.auth.signingIn : t.auth.signIn}
          </button>
        </form>
      </AuthCard>
      <p className="text-center text-[14px] text-[var(--color-muted)]">
        {t.auth.noAccount}{" "}
        <Link href="/sign-up" className="font-semibold">
          {t.auth.createAccount}
        </Link>
      </p>
    </>
  );
}
