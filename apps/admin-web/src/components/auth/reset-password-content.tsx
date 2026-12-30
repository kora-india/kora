"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { ArrowLeft, Check, Eye, EyeOff } from "lucide-react";
import {
  AuthShell,
  AuthSpinner,
  authButtonClass,
  authInputClass,
} from "@/components/auth/auth-shell";
import { resetPassword } from "@/lib/actions/password-reset";

const ResetPasswordSchema = z
  .object({
    newPassword: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

type ResetPasswordInput = z.infer<typeof ResetPasswordSchema>;

export function ResetPasswordContent({ token }: Readonly<{ token: string }>) {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  // Why the reset was refused; stays on the page, with a way to a new link.
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordInput>({
    resolver: zodResolver(ResetPasswordSchema),
  });

  const onSubmit = async (data: ResetPasswordInput) => {
    setError(null);
    try {
      const result = await resetPassword({ token, ...data });
      if (result.error) {
        setError(result.error);
        return;
      }
    } catch {
      toast.error(
        "Couldn't reset your password. Check your internet and try again.",
      );
      return;
    }
    toast.success("Password reset. Please sign in with your new password.");
    router.push("/login");
  };

  const newPassword = watch("newPassword") ?? "";
  const confirmPassword = watch("confirmPassword") ?? "";

  if (!token) {
    return (
      <AuthShell
        title="This link doesn't work"
        subtitle="The reset link is incomplete. Request a new one and open it from your email."
      >
        <Link href="/forgot-password" className={authButtonClass}>
          Request a new link
        </Link>
        <BackToSignIn />
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Set a new password"
      subtitle="You'll be signed out everywhere and use it from now on"
    >
      {error && (
        <div
          role="alert"
          className="mb-5 rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive"
        >
          {error}
          <Link
            href="/forgot-password"
            className="mt-1.5 block w-fit font-medium underline underline-offset-2"
          >
            Get a new link
          </Link>
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div>
          <label
            htmlFor="new-password"
            className="text-sm font-medium mb-1.5 block"
          >
            New password
          </label>
          <div className="relative">
            <input
              {...register("newPassword")}
              id="new-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              aria-invalid={!!errors.newPassword}
              aria-describedby="new-password-hint"
              className={`${authInputClass} pr-10`}
            />
            <button
              type="button"
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword(!showPassword)}
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" aria-hidden />
              ) : (
                <Eye className="w-4 h-4" aria-hidden />
              )}
            </button>
          </div>
          <FieldHint
            id="new-password-hint"
            met={newPassword.length >= 8}
            error={errors.newPassword?.message}
          >
            At least 8 characters
          </FieldHint>
        </div>

        <div>
          <label
            htmlFor="confirm-password"
            className="text-sm font-medium mb-1.5 block"
          >
            Confirm password
          </label>
          <input
            {...register("confirmPassword")}
            id="confirm-password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            aria-invalid={!!errors.confirmPassword}
            aria-describedby="confirm-password-hint"
            className={authInputClass}
          />
          <FieldHint
            id="confirm-password-hint"
            met={confirmPassword !== "" && confirmPassword === newPassword}
            error={errors.confirmPassword?.message}
          >
            {confirmPassword !== "" && confirmPassword === newPassword
              ? "Passwords match"
              : "Type the same password again"}
          </FieldHint>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className={authButtonClass}
        >
          {isSubmitting && <AuthSpinner />}
          Reset password
        </button>
      </form>

      <BackToSignIn />
    </AuthShell>
  );
}

/** The line under a password field: its rule, a tick once met, or the error. */
function FieldHint({
  id,
  met,
  error,
  children,
}: Readonly<{
  id: string;
  met: boolean;
  error?: string;
  children: ReactNode;
}>) {
  if (met) {
    return (
      <p
        id={id}
        className="mt-1.5 flex items-center gap-1 text-xs text-green-700 dark:text-green-400"
      >
        <Check className="h-3.5 w-3.5" aria-hidden />
        {children}
      </p>
    );
  }
  return (
    <p
      id={id}
      className={`mt-1.5 text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}
    >
      {error ?? children}
    </p>
  );
}

function BackToSignIn() {
  return (
    <div className="mt-8 text-sm">
      <Link
        href="/login"
        className="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back to sign in
      </Link>
    </div>
  );
}
