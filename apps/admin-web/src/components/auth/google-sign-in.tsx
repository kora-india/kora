"use client";

import { useEffect, useState } from "react";
import { getProviders, signIn } from "next-auth/react";
import { Loader2 } from "lucide-react";

/** Must match GOOGLE_SIGNUP_COOKIE in @schoolos/auth. */
const SIGNUP_COOKIE = "kora_google_signup";

/** What each sign-in problem means, for the login page. */
export function authErrorMessage(code: string | null): string | null {
  switch (code) {
    case null:
    case "":
      return null;
    case "GoogleNoAccount":
      return "There's no Kora account for that Google email. If your school uses Kora, ask your school admin to add you. To start a new school, sign up.";
    case "GoogleEmailUnverified":
      return "Google hasn't verified that email address, so it can't be used to sign in.";
    case "GoogleAccountDisabled":
      return "This login is turned off, or the school's account is suspended. Contact your school admin.";
    case "GoogleNotForSuperAdmin":
      return "The platform admin signs in with email and password.";
    case "CredentialsSignin":
      return "Invalid email or password.";
    default:
      return "Google sign-in didn't finish. Please try again.";
  }
}

/** The ?error= the sign-in sent back, read once on the page. */
export function useAuthError() {
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    setCode(new URLSearchParams(window.location.search).get("error"));
  }, []);
  return code;
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

/**
 * "Continue with Google". Shows only when the server has Google set up.
 * On the sign-up page it lets a new email become a school admin account.
 */
export function GoogleSignInButton({
  mode = "signin",
  callbackUrl,
}: Readonly<{ mode?: "signin" | "signup"; callbackUrl: string }>) {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    getProviders()
      .then((p) => alive && setEnabled(Boolean(p?.google)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!enabled) return null;

  const go = () => {
    setBusy(true);
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie =
      mode === "signup"
        ? `${SIGNUP_COOKIE}=1; Max-Age=600; Path=/; SameSite=Lax${secure}`
        : `${SIGNUP_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax${secure}`;
    signIn("google", { callbackUrl }).catch(() => setBusy(false));
  };

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={go}
        disabled={busy}
        className="flex h-11 w-full items-center justify-center gap-3 rounded-lg border bg-background text-sm font-medium transition-colors hover:bg-muted disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <GoogleLogo />}
        {mode === "signup" ? "Sign up with Google" : "Continue with Google"}
      </button>
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or with email
        <span className="h-px flex-1 bg-border" />
      </div>
    </div>
  );
}
