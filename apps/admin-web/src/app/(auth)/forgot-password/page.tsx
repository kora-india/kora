"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { ArrowLeft, MailCheck } from "lucide-react";
import {
  AuthShell,
  AuthSpinner,
  authButtonClass,
  authInputClass,
} from "@/components/auth/auth-shell";
import { requestPasswordReset } from "@/lib/actions/password-reset";

const ForgotPasswordSchema = z.object({
  email: z.string().email("Invalid email address"),
});

type ForgotPasswordInput = z.infer<typeof ForgotPasswordSchema>;

/** How long to wait before another link can be sent. */
const RESEND_COOLDOWN_MS = 60 * 1000;
const COOLDOWN_KEY = "kora_password_reset_cooldown_until";

/** When the wait ends, kept for this tab so a reload doesn't skip it. */
function savedCooldown() {
  try {
    return Number(sessionStorage.getItem(COOLDOWN_KEY)) || 0;
  } catch {
    return 0;
  }
}

/** Seconds left until `until`, ticking down once a second. */
function useSecondsLeft(until: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (until <= Date.now()) return;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= until) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

export default function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [resending, setResending] = useState(false);
  const secondsLeft = useSecondsLeft(cooldownUntil);

  useEffect(() => {
    setCooldownUntil(savedCooldown());
  }, []);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(ForgotPasswordSchema),
  });

  /** Asks for a link and starts the wait; false if it was refused. */
  const send = async (email: string) => {
    try {
      const result = await requestPasswordReset({ email });
      if (result.error) {
        toast.error(result.error);
        return false;
      }
    } catch {
      toast.error("Couldn't send the link. Check your internet and try again.");
      return false;
    }
    const until = Date.now() + RESEND_COOLDOWN_MS;
    setCooldownUntil(until);
    try {
      sessionStorage.setItem(COOLDOWN_KEY, String(until));
    } catch {
      // Private mode: the wait still applies until the page reloads.
    }
    setSentTo(email.trim());
    return true;
  };

  const onSubmit = async (data: ForgotPasswordInput) => {
    await send(data.email);
  };

  const resend = async () => {
    if (!sentTo) return;
    setResending(true);
    const sent = await send(sentTo);
    setResending(false);
    if (sent) toast.success("Another link is on its way");
  };

  if (sentTo) {
    return (
      <AuthShell
        title="Check your email"
        subtitle="Open the link we send you to choose a new password"
      >
        <div className="space-y-5">
          <div
            role="status"
            className="flex items-start gap-3 rounded-lg border bg-muted/40 p-4"
          >
            <MailCheck
              className="mt-0.5 h-5 w-5 shrink-0 text-violet-600 dark:text-violet-400"
              aria-hidden
            />
            <p className="min-w-0 text-sm leading-relaxed text-muted-foreground">
              If a Kora account uses{" "}
              <span className="break-words font-medium text-foreground">
                {sentTo}
              </span>
              , a reset link is on its way. It expires in 1 hour.
            </p>
          </div>

          <p className="text-sm text-muted-foreground">
            It can take a minute to arrive. If you don&apos;t see it, check your
            spam folder.
          </p>

          <button
            type="button"
            onClick={resend}
            disabled={secondsLeft > 0 || resending}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border text-sm font-medium tabular-nums transition-colors hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 disabled:hover:bg-transparent"
          >
            {resending && <AuthSpinner />}
            {secondsLeft > 0 ? `Resend link in ${secondsLeft}s` : "Resend link"}
          </button>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
          <BackToSignIn />
          <button
            type="button"
            onClick={() => setSentTo(null)}
            className="font-medium text-violet-600 hover:underline dark:text-violet-400"
          >
            Use a different email
          </button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Forgot your password?"
      subtitle="Enter your email and we'll send you a link to reset it"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <label htmlFor="email" className="text-sm font-medium mb-1.5 block">
            Email address
          </label>
          <input
            {...register("email")}
            id="email"
            type="email"
            autoComplete="email"
            placeholder="admin@school.edu.in"
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? "email-error" : undefined}
            className={authInputClass}
          />
          {errors.email && (
            <p id="email-error" className="text-xs text-destructive mt-1">
              {errors.email.message}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting || secondsLeft > 0}
          className={`${authButtonClass} tabular-nums`}
        >
          {isSubmitting && <AuthSpinner />}
          {secondsLeft > 0
            ? `Send another link in ${secondsLeft}s`
            : "Send reset link"}
        </button>
      </form>

      <div className="mt-8 text-sm">
        <BackToSignIn />
      </div>
    </AuthShell>
  );
}

function BackToSignIn() {
  return (
    <Link
      href="/login"
      className="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground"
    >
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back to sign in
    </Link>
  );
}
