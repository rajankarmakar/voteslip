"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSignUp } from "@clerk/nextjs";
import { useT } from "@/lib/i18n/client";
import { cleanCode, isUsername, MIN_PASSWORD, passwordStrength } from "@/lib/validation/auth";
import { AuthCard, Brand, clerkCode, CodeInput, enterIfSignedIn, ErrorAlert, GoogleButton, goToApp, Hint, OrLine, PasswordInput, Steps } from "../ui";

/** Seconds before "আবার পাঠান" works again. */
const RESEND_WAIT = 45;

type Fields = { name: string; username: string; email: string };

/** Clerk's error for a failed sign-up, with the field it is about. */
function clerkParam(error: unknown): string {
  const e = error as { errors?: { meta?: { paramName?: string } }[] } | null;
  return e?.errors?.[0]?.meta?.paramName ?? "";
}

export function SignUpForm() {
  const { signUp, fetchStatus } = useSignUp();
  const t = useT();
  const busy = fetchStatus === "fetching";
  const [step, setStep] = useState<"form" | "verify">("form");
  const [fields, setFields] = useState<Fields>({ name: "", username: "", email: "" });
  const [strength, setStrength] = useState(passwordStrength(""));
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(0);

  // The resend countdown ticks once a second while it runs.
  const left = Math.max(0, RESEND_WAIT - Math.floor((now - sentAt) / 1000));
  useEffect(() => {
    if (step !== "verify") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step]);

  function explain(e: unknown) {
    const code = clerkCode(e);
    const param = clerkParam(e);
    if (code === "form_identifier_exists") return param === "username" ? t.auth.usernameTaken : t.auth.emailTaken;
    if (code === "form_password_pwned" || code === "form_password_validation_failed" || code === "form_password_not_strong_enough") return t.auth.weakPassword;
    if (code === "form_password_length_too_short") return t.auth.shortPassword;
    if (code.startsWith("form_username")) return t.auth.badUsername;
    if (code === "form_param_format_invalid") return param === "username" ? t.auth.badUsername : t.auth.badEmail;
    // Unmapped: show the general message; in development, say what Clerk said (e.g. a field
    // the Clerk instance has turned off).
    if (process.env.NODE_ENV !== "production") console.warn("Clerk sign-up error:", code, param);
    return t.auth.signUpFailed;
  }

  async function finish() {
    const { error: e } = await signUp.finalize({
      navigate: ({ decorateUrl }) => goToApp(decorateUrl),
    });
    if (e) setError(t.auth.signUpFailed);
  }

  function codeSent() {
    const at = Date.now();
    setSentAt(at);
    setNow(at);
  }

  async function submit(form: FormData) {
    setError(null);
    setNote(null);
    const next: Fields = {
      name: String(form.get("name") ?? "").trim(),
      username: String(form.get("username") ?? "").trim().toLowerCase(),
      email: String(form.get("email") ?? "").trim(),
    };
    const password = String(form.get("password") ?? "");
    setFields(next);
    if (!isUsername(next.username)) return setError(t.auth.badUsername);
    if (password.length < MIN_PASSWORD) return setError(t.auth.shortPassword);

    const { error: e } = await signUp.password({
      emailAddress: next.email,
      username: next.username,
      password,
      // Copied to the new user; Settings shows it until the profile has its own name.
      unsafeMetadata: next.name ? { fullName: next.name } : {},
    });
    if (e) {
      if (!enterIfSignedIn(e)) setError(explain(e));
      return;
    }
    if (signUp.status === "complete") return finish();
    if (signUp.unverifiedFields.includes("email_address")) {
      const { error: sendError } = await signUp.verifications.sendEmailCode();
      if (sendError) return setError(t.auth.signUpFailed);
      codeSent();
      setStep("verify");
      return;
    }
    setError(t.auth.signUpFailed);
  }

  async function verify(form: FormData) {
    setError(null);
    setNote(null);
    const code = cleanCode(String(form.get("code") ?? ""));
    if (code.length !== 6) return setError(t.auth.wrongCode);
    const { error: e } = await signUp.verifications.verifyEmailCode({ code });
    if (e) return setError(clerkCode(e) === "verification_expired" ? t.auth.codeExpired : t.auth.wrongCode);
    if (signUp.status === "complete") return finish();
    setError(t.auth.signUpFailed);
  }

  async function resend() {
    setError(null);
    const { error: e } = await signUp.verifications.sendEmailCode();
    if (e) return setError(t.auth.signUpFailed);
    codeSent();
    setNote(t.auth.codeResent);
  }

  async function changeEmail() {
    setError(null);
    setNote(null);
    await signUp.reset();
    setStrength(passwordStrength(""));
    setStep("form");
  }

  async function google() {
    setError(null);
    const { error: e } = await signUp.sso({
      strategy: "oauth_google",
      redirectCallbackUrl: "/sign-in/sso-callback",
      redirectUrl: "/",
    });
    if (e && !enterIfSignedIn(e)) setError(t.auth.googleSignUpFailed);
  }

  const footer = (
    <p className="text-center text-[14px] text-[var(--color-muted)]">
      {t.auth.haveAccount}{" "}
      <Link href="/sign-in" className="font-semibold">
        {t.auth.signInLink}
      </Link>
    </p>
  );

  if (step === "verify") {
    return (
      <>
        <Brand />
        <AuthCard
          title={t.auth.verifyTitle}
          sub={t.auth.codeSent(fields.email)}
          top={<Steps step={2} />}
          icon={
            <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#e3f1ea]">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="M3 7l9 6 9-6" />
              </svg>
            </span>
          }
        >
          {error && <ErrorAlert>{error}</ErrorAlert>}
          {note && !error && (
            <p role="status" className="text-center text-[14px] text-[var(--color-primary)]">
              {note}
            </p>
          )}
          <form action={verify} className="flex flex-col gap-3.5">
            <CodeInput />
            <button type="submit" className="btn w-full !min-h-12" disabled={busy}>
              {busy ? t.common.wait : t.auth.verifyStart}
            </button>
          </form>
          <div className="flex items-center justify-between text-[14px]">
            <button type="button" className="font-medium text-[var(--color-primary)] hover:underline" onClick={changeEmail} disabled={busy}>
              {t.auth.changeEmail}
            </button>
            {left > 0 ? (
              <span className="text-[var(--color-muted)]">{t.auth.resendIn(left)}</span>
            ) : (
              <button type="button" className="font-medium text-[var(--color-primary)] hover:underline" onClick={resend} disabled={busy}>
                {t.auth.resendNow}
              </button>
            )}
          </div>
        </AuthCard>
        {footer}
      </>
    );
  }

  return (
    <>
      <Brand />
      <AuthCard title={t.auth.signUpTitle} sub={t.auth.signUpSub} top={<Steps step={1} />}>
        <GoogleButton onClick={google} disabled={busy} label={t.auth.googleSignUp} />
        <OrLine />
        {error && <ErrorAlert>{error}</ErrorAlert>}
        {/* onSubmit, not action: a failed try must not clear what was typed. */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit(new FormData(e.currentTarget));
          }}
          className="flex flex-col gap-3.5"
        >
          <label className="lbl">
            {t.auth.name}
            <input className="in" type="text" name="name" autoComplete="name" placeholder={t.auth.namePlaceholder} maxLength={100} defaultValue={fields.name} />
          </label>
          <label className="lbl">
            {t.auth.username}
            <input
              className="in"
              type="text"
              name="username"
              autoComplete="username"
              placeholder={t.auth.usernamePlaceholder}
              required
              minLength={4}
              maxLength={32}
              pattern="[a-zA-Z0-9_]{4,32}"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="su-username-hint"
              defaultValue={fields.username}
            />
            <Hint id="su-username-hint">{t.auth.usernameHint}</Hint>
          </label>
          <label className="lbl">
            {t.auth.email}
            <input
              className="in"
              type="email"
              name="email"
              autoComplete="email"
              placeholder="name@example.com"
              required
              maxLength={254}
              aria-describedby="su-email-hint"
              defaultValue={fields.email}
            />
            <Hint id="su-email-hint">{t.auth.emailHint}</Hint>
          </label>
          <PasswordInput name="password" autoComplete="new-password" label={t.auth.password} onChange={(v) => setStrength(passwordStrength(v))}>
            <span className="mt-2 flex gap-1" aria-hidden="true">
              {[1, 2, 3, 4].map((i) => (
                <i
                  key={i}
                  className={`h-1 flex-1 rounded-sm ${i > strength ? "bg-[var(--color-border)]" : strength === 1 ? "bg-[#c0392b]" : "bg-[var(--color-primary)]"}`}
                />
              ))}
            </span>
            <Hint>
              {strength > 0 && <span className="font-medium text-[var(--color-ink)]">{t.auth.strength(strength)} — </span>}
              {t.auth.passwordHint}
            </Hint>
          </PasswordInput>
          {/* Clerk's bot check draws itself here when the instance turns it on. */}
          <div id="clerk-captcha" />
          <button type="submit" className="btn w-full !min-h-12" disabled={busy}>
            {busy ? t.auth.signingUp : t.auth.signUp}
          </button>
        </form>
      </AuthCard>
      {footer}
    </>
  );
}
