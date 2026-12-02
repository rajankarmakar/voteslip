"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSignUp } from "@clerk/nextjs";
import { useT } from "@/lib/i18n/client";
import { isUsername } from "@/lib/validation/auth";
import { AuthCard, Brand, clerkCode, ErrorAlert, goToApp, Hint, Steps } from "../../ui";

export function ContinueForm() {
  const { signUp, fetchStatus } = useSignUp();
  const router = useRouter();
  const t = useT();
  const busy = fetchStatus === "fetching";
  const [error, setError] = useState<string | null>(null);

  // Nothing in progress (opened directly, or the sign-up expired): start again.
  if (!signUp.id || signUp.status !== "missing_requirements") {
    return (
      <>
        <Brand />
        <AuthCard title={t.auth.continueTitle}>
          <ErrorAlert>{t.auth.noSignUp}</ErrorAlert>
          <Link href="/sign-up" className="btn w-full !min-h-12">
            {t.auth.signUp}
          </Link>
        </AuthCard>
      </>
    );
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const username = String(new FormData(e.currentTarget).get("username") ?? "").trim().toLowerCase();
    if (!isUsername(username)) return setError(t.auth.badUsername);
    const { error: err } = await signUp.update({ username });
    if (err) {
      const code = clerkCode(err);
      return setError(code === "form_identifier_exists" ? t.auth.usernameTaken : code.startsWith("form_username") || code === "form_param_format_invalid" ? t.auth.badUsername : t.auth.signUpFailed);
    }
    if (signUp.status !== "complete") return setError(t.auth.signUpFailed);
    const { error: finErr } = await signUp.finalize({
      navigate: ({ decorateUrl }) => goToApp(decorateUrl, router.push),
    });
    if (finErr) setError(t.auth.signUpFailed);
  }

  return (
    <>
      <Brand />
      <AuthCard title={t.auth.continueTitle} sub={t.auth.continueSub} top={<Steps step={2} />}>
        {error && <ErrorAlert>{error}</ErrorAlert>}
        <form onSubmit={submit} className="flex flex-col gap-3.5">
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
              autoFocus
              defaultValue={signUp.username ?? ""}
              aria-describedby="su-username-hint"
            />
            <Hint id="su-username-hint">{t.auth.usernameHint}</Hint>
          </label>
          <button type="submit" className="btn w-full !min-h-12" disabled={busy}>
            {busy ? t.common.wait : t.auth.continueGo}
          </button>
        </form>
      </AuthCard>
    </>
  );
}
