"use client";

import { useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n/client";

// Pieces shared by the sign-in, sign-up and reset screens (approved design, boards Login,
// Signup, Reset).

export function Brand() {
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-2.5 text-center">
      <span className="inline-flex h-[52px] w-[52px] items-center justify-center rounded-[14px] bg-[var(--color-primary)]">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="4" y="3" width="16" height="18" rx="2" />
          <path d="M8 8h8M8 12h8M8 16h5" />
        </svg>
      </span>
      <div className="text-[22px] font-bold">{t.common.brand}</div>
    </div>
  );
}

/** The white card with a centred heading; `top` goes above it (step bars), `icon` over the title. */
export function AuthCard({ title, sub, top, icon, children }: { title: string; sub?: ReactNode; top?: ReactNode; icon?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby="auth-h" className="flex flex-col gap-[18px] rounded-[14px] border border-[var(--color-border)] bg-white p-7">
      {top}
      <div className="flex flex-col items-center gap-0.5 text-center">
        {icon && <div className="mb-2">{icon}</div>}
        <h1 id="auth-h" className="text-2xl font-bold">
          {title}
        </h1>
        {sub && <p className="sub text-[14px]">{sub}</p>}
      </div>
      {children}
    </section>
  );
}

export function GoogleButton({ onClick, disabled, label }: { onClick: () => void; disabled?: boolean; label?: string }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-12 w-full items-center justify-center gap-2.5 rounded-lg border border-[#aebdb4] bg-white font-semibold text-[var(--color-ink)] hover:border-[#8fa99a] hover:bg-[var(--color-ground)] disabled:opacity-60"
    >
      {/* Google "G" mark */}
      <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
      </svg>
      {label ?? t.auth.google}
    </button>
  );
}

export function OrLine() {
  const t = useT();
  return (
    <div className="flex items-center gap-3 text-[13px] text-[var(--color-muted)]">
      <span className="h-px flex-1 bg-[var(--color-border)]" />
      {t.auth.or}
      <span className="h-px flex-1 bg-[var(--color-border)]" />
    </div>
  );
}

export function ErrorAlert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2.5 rounded-lg bg-[#fdecea] px-3 py-2.5 text-[14px] text-[#8f1d12]">
      <svg className="mt-0.5 flex-none" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v5M12 16h.01" />
      </svg>
      {children}
    </p>
  );
}

/** A password box with a show/hide eye. */
export function PasswordInput({
  name,
  autoComplete,
  label,
  onChange,
  children,
}: {
  name: string;
  autoComplete: "current-password" | "new-password";
  label: string;
  onChange?: (value: string) => void;
  /** Shown under the box, inside the label (e.g. the strength meter). */
  children?: ReactNode;
}) {
  const t = useT();
  const [shown, setShown] = useState(false);
  return (
    <label className="lbl">
      {label}
      <span className="relative block">
        <input
          className="in !pr-12"
          type={shown ? "text" : "password"}
          name={name}
          autoComplete={autoComplete}
          required
          maxLength={128}
          onChange={onChange && ((e) => onChange(e.target.value))}
        />
        <button
          type="button"
          className="absolute right-1 top-2 inline-flex h-10 w-10 items-center justify-center rounded-md text-[var(--color-muted)] hover:bg-[#eef3ef]"
          aria-label={shown ? t.auth.hidePassword : t.auth.showPassword}
          aria-pressed={shown}
          onClick={() => setShown((s) => !s)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
            <circle cx="12" cy="12" r="3" />
            {shown && <path d="M4 4l16 16" />}
          </svg>
        </button>
      </span>
      {children}
    </label>
  );
}

/** The two bars over the sign-up card: form, then email code. */
export function Steps({ step }: { step: 1 | 2 }) {
  return (
    <div className="flex justify-center gap-1.5" aria-hidden="true">
      <i className="h-1 w-7 rounded-sm bg-[var(--color-primary)]" />
      <i className={`h-1 w-7 rounded-sm ${step === 2 ? "bg-[var(--color-primary)]" : "bg-[var(--color-border)]"}`} />
    </div>
  );
}

/** Field hint text under an input (inside its label). */
export function Hint({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <span id={id} className="mt-1 block text-[13px] font-normal text-[var(--color-muted)]">
      {children}
    </span>
  );
}

/** The big centred six-digit code box. */
export function CodeInput() {
  const t = useT();
  return (
    <label className="lbl">
      {t.auth.code}
      <input
        className="in text-center font-mono text-2xl font-bold tracking-[0.6em]"
        name="code"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={11}
        required
        autoFocus
      />
    </label>
  );
}

/**
 * Into the app once Clerk has a session. A full page load, not a client-side push: the
 * server must read the new session cookie, and the router may still hold the redirect to
 * /sign-in it cached while signed out (that sent people back to the login after Google).
 */
export function goToApp(decorateUrl: (u: string) => string = (u) => u) {
  window.location.assign(decorateUrl("/"));
}

/** Clerk refuses a new sign-in/up when this browser already has a session: just go in. */
export function enterIfSignedIn(error: unknown): boolean {
  if (clerkCode(error) !== "session_exists") return false;
  goToApp();
  return true;
}

/** The first Clerk error code of a failed call (API errors carry a list). */
export function clerkCode(error: unknown): string {
  const e = error as { errors?: { code?: string }[]; code?: string } | null;
  return e?.errors?.[0]?.code ?? e?.code ?? "";
}
