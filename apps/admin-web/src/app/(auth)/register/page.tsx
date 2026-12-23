"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { GoogleSignInButton } from "@/components/auth/google-sign-in";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { z } from "zod";
import { Eye, EyeOff, MailCheck, RotateCw } from "lucide-react";
import {
  AuthShell,
  AuthSpinner,
  authButtonClass,
  authInputClass,
} from "@/components/auth/auth-shell";

const RegisterSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Name must be at least 3 characters")
    .max(100, "Name cannot exceed 100 characters"),
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

type RegisterInput = z.infer<typeof RegisterSchema>;

export default function RegisterPage() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [otp, setOtp] = useState("");
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isResendingOtp, setIsResendingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isVerifying, setIsVerifying] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<RegisterInput>({
    resolver: zodResolver(RegisterSchema),
  });

  const onSendOtp = async (data: RegisterInput) => {
    setIsSendingOtp(true);
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: data.email }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Failed to send OTP");

      toast.success("OTP sent to your email");
      setResendCooldown(30);
      setStep(2);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setIsSendingOtp(false);
    }
  };

  const onResendOtp = async () => {
    if (resendCooldown > 0 || isResendingOtp) return;
    const email = getValues("email");
    if (!email) {
      toast.error("Email address is missing");
      return;
    }

    setIsResendingOtp(true);
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Failed to resend OTP");

      toast.success("A new verification code has been sent to your email");
      setOtp("");
      setResendCooldown(30);
    } catch (err: any) {
      toast.error(err.message || "Failed to resend OTP");
    } finally {
      setIsResendingOtp(false);
    }
  };

  const onVerifyOtp = async () => {
    if (otp.length !== 6) {
      toast.error("Please enter a valid 6-digit OTP");
      return;
    }
    setIsVerifying(true);
    const data = getValues();
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, otp }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Registration failed");

      // Sign in the user
      const signInResult = await signIn("credentials", {
        email: data.email,
        password: data.password,
        redirect: false,
        // Its own destination: otherwise the result is read from this page's
        // address, and an old ?error= there reads as a failed sign-in.
        callbackUrl: "/setup",
      });

      if (signInResult?.error) {
        toast.error(
          "Account created, but auto-login failed. Please sign in manually.",
        );
        router.push("/login");
        return;
      }

      toast.success("Account created successfully!");
      router.push("/setup");
      router.refresh();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <AuthShell
      title={step === 1 ? "Create an account" : "Verify your email"}
      subtitle={
        step === 1
          ? "Start managing your school on Kora"
          : "One last step to create your account"
      }
    >
      {step === 1 ? (
        <>
          <div className="mb-4">
            {/* A new school admin goes on to set the school up. */}
            <GoogleSignInButton mode="signup" callbackUrl="/setup" />
          </div>

          <form onSubmit={handleSubmit(onSendOtp)} className="space-y-4">
            <div>
              <label
                htmlFor="name"
                className="text-sm font-medium mb-1.5 block"
              >
                Full name
              </label>
              <input
                {...register("name")}
                id="name"
                type="text"
                maxLength={20}
                autoComplete="name"
                placeholder="John Doe"
                className={authInputClass}
              />
              {errors.name && (
                <p className="text-xs text-destructive mt-1">
                  {errors.name.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="email"
                className="text-sm font-medium mb-1.5 block"
              >
                Email address
              </label>
              <input
                {...register("email")}
                id="email"
                type="email"
                autoComplete="email"
                placeholder="admin@school.edu.in"
                className={authInputClass}
              />
              {errors.email && (
                <p className="text-xs text-destructive mt-1">
                  {errors.email.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="password"
                className="text-sm font-medium mb-1.5 block"
              >
                Password
              </label>
              <div className="relative">
                <input
                  {...register("password")}
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="••••••••"
                  className={`${authInputClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {errors.password && (
                <p className="text-xs text-destructive mt-1">
                  {errors.password.message}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSendingOtp}
              className={authButtonClass}
            >
              {isSendingOtp && <AuthSpinner />}
              Continue
            </button>
          </form>
        </>
      ) : (
        <div className="space-y-4">
          <div className="rounded-lg border bg-muted/40 p-4 flex items-start gap-3">
            <MailCheck className="w-5 h-5 mt-0.5 shrink-0 text-violet-600 dark:text-violet-400" />
            <div>
              <h3 className="text-sm font-medium mb-0.5">Check your email</h3>
              <p className="text-xs text-muted-foreground">
                We&apos;ve sent a 6-digit code to{" "}
                <span className="font-medium text-foreground">
                  {getValues("email")}
                </span>
                .
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="otp" className="text-sm font-medium block">
                Verification code
              </label>
              {resendCooldown > 0 ? (
                <span className="text-xs text-muted-foreground tabular-nums">
                  Resend in {resendCooldown}s
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onResendOtp}
                  disabled={isResendingOtp}
                  className="text-xs text-violet-600 hover:underline inline-flex items-center gap-1 disabled:opacity-50"
                >
                  {isResendingOtp && (
                    <RotateCw className="w-3 h-3 animate-spin" />
                  )}
                  {isResendingOtp ? "Sending..." : "Resend code"}
                </button>
              )}
            </div>
            <input
              id="otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && otp.length === 6 && !isVerifying) {
                  e.preventDefault();
                  onVerifyOtp();
                }
              }}
              placeholder="000000"
              className={`${authInputClass} h-12 text-center tracking-[0.5em] text-lg font-mono`}
              autoFocus
            />
            <p className="mt-2 text-xs text-muted-foreground">
              Didn&apos;t get it? Check your spam folder.
            </p>
          </div>

          <button
            type="button"
            onClick={onVerifyOtp}
            disabled={isVerifying || otp.length !== 6}
            className={authButtonClass}
          >
            {isVerifying && <AuthSpinner />}
            Verify & Create Account
          </button>
          <button
            type="button"
            onClick={() => setStep(1)}
            className="w-full text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            Edit details
          </button>
        </div>
      )}

      <p className="mt-6 text-center text-xs leading-relaxed text-muted-foreground">
        By creating an account you agree to our{" "}
        <Link
          href="/terms"
          target="_blank"
          className="text-violet-600 hover:underline"
        >
          terms of service
        </Link>{" "}
        and{" "}
        <Link
          href="/privacy"
          target="_blank"
          className="text-violet-600 hover:underline"
        >
          privacy policy
        </Link>
        .
      </p>

      <div className="mt-8 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-medium text-violet-600 hover:underline"
        >
          Sign in
        </Link>
      </div>
    </AuthShell>
  );
}
