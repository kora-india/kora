"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import {
  Laptop,
  Loader2,
  LogOut,
  MonitorSmartphone,
  Smartphone,
} from "lucide-react";
import { SettingsCard } from "@/components/settings/settings-card";
import { useConfirmAction } from "@/components/ui/confirm-provider";
import {
  signOutMySession,
  signOutOtherSessions,
  type DeviceSession,
} from "@/lib/actions/sessions";

const isPhone = (device: string) => /iPhone|Android|iPad/.test(device);

/** "Where you're signed in": this account's sessions, each one signed out on its own or all at once. */
export function SessionsCard({
  tracked,
  sessions,
}: Readonly<{ tracked: boolean; sessions: DeviceSession[] }>) {
  const router = useRouter();
  const confirm = useConfirmAction();
  const [busy, setBusy] = useState<string | null>(null);
  const others = sessions.filter((s) => !s.current);

  const signOutOne = async (s: DeviceSession) => {
    const ok = await confirm(
      s.current
        ? {
            title: "Sign out on this device?",
            description: "You'll need to sign in again here.",
            confirmLabel: "Sign out",
            variant: "default",
          }
        : {
            title: `Sign out ${s.device}?`,
            description:
              "That device is signed out straight away and has to sign in again.",
            confirmLabel: "Sign out",
          },
    );
    if (!ok) return;
    setBusy(s.key);
    const res = await signOutMySession(s.key);
    setBusy(null);
    if ("error" in res) return toast.error(res.error);
    if (res.current) {
      await signOut({ callbackUrl: "/login" });
      return;
    }
    toast.success(`${s.device} is signed out`);
    router.refresh();
  };

  const signOutOthers = async () => {
    const ok = await confirm({
      title: `Sign out ${others.length} other ${others.length === 1 ? "device" : "devices"}?`,
      description:
        "Every other place you're signed in is signed out straight away. This device stays signed in.",
      confirmLabel: "Sign out others",
    });
    if (!ok) return;
    setBusy("others");
    const res = await signOutOtherSessions();
    setBusy(null);
    if ("error" in res) return toast.error(res.error);
    toast.success(
      res.ended === 1
        ? "1 other device signed out"
        : `${res.ended} other devices signed out`,
    );
    router.refresh();
  };

  return (
    <SettingsCard
      icon={MonitorSmartphone}
      title="Where you're signed in"
      description="Devices signed in to your account. Sign out any you don't recognise, or that you no longer use."
      action={
        tracked && others.length > 0 ? (
          <button
            type="button"
            onClick={signOutOthers}
            disabled={busy !== null}
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            {busy === "others" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LogOut className="h-4 w-4" />
            )}
            Sign out everywhere else
          </button>
        ) : undefined
      }
    >
      {!tracked ? (
        <p className="text-sm text-muted-foreground">
          Signed-in devices can&apos;t be listed on this server yet.
        </p>
      ) : sessions.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          This device signed in before devices were listed here. It shows up
          after your next sign-in.
        </p>
      ) : (
        <ul className="-my-2 divide-y">
          {sessions.map((s) => {
            const Icon = isPhone(s.device) ? Smartphone : Laptop;
            return (
              <li key={s.key} className="flex items-center gap-3 py-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <Icon className="h-4 w-4" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {s.device}
                    {s.current && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        This device
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {s.current
                      ? "Active now"
                      : `Last active ${formatDistanceToNow(s.lastSeenAt, { addSuffix: true })}`}
                    {" · "}Signed in{" "}
                    {new Date(s.createdAt).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                    })}
                    {s.method === "google" ? " with Google" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => signOutOne(s)}
                  disabled={busy !== null}
                  aria-label={`Sign out ${s.device}${s.current ? " (this device)" : ""}`}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium hover:bg-muted disabled:opacity-50"
                >
                  {busy === s.key ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  Sign out
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </SettingsCard>
  );
}
