"use client";

import { signOut } from "next-auth/react";
import { useConfirmAction } from "@/components/ui/confirm-provider";

/** Signs out after asking, so a stray click doesn't end someone's work. */
export function useConfirmSignOut(
  description = "You'll need to sign in again to use Kora on this device.",
) {
  const confirm = useConfirmAction();
  return async () => {
    const ok = await confirm({
      title: "Sign out?",
      description,
      confirmLabel: "Sign out",
      variant: "default",
    });
    if (ok) await signOut({ callbackUrl: "/login" });
  };
}

/** A sign-out button that asks first. */
export function SignOutButton({
  className,
  title,
  description,
  children,
}: Readonly<{
  className?: string;
  title?: string;
  description?: string;
  children: React.ReactNode;
}>) {
  const signOutNow = useConfirmSignOut(description);
  return (
    <button
      type="button"
      onClick={signOutNow}
      title={title}
      className={className}
    >
      {children}
    </button>
  );
}
