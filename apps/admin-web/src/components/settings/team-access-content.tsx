"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2, LogOut, ShieldCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { useConfirmAction } from "@/components/ui/confirm-provider";
import { signOutMemberEverywhere } from "@/lib/actions/sessions";
import { cn } from "@schoolos/utils";
import {
  PERMISSION_MODULES,
  UserRole,
  type Permissions,
  type StaffRole,
} from "@schoolos/types";
import { SettingsCard } from "@/components/settings/settings-card";
import { MemberAccessDialog } from "./member-access-dialog";

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  permissions: Permissions;
  /** False while the role's defaults apply. */
  customized: boolean;
}

const ROLE_BADGES: Record<StaffRole, { label: string; className: string }> = {
  [UserRole.TEACHER]: {
    label: "Teacher",
    className:
      "bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-300",
  },
  [UserRole.ACCOUNTANT]: {
    label: "Accountant",
    className:
      "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300",
  },
};

const labelsAt = (permissions: Permissions, level: "view" | "manage") =>
  PERMISSION_MODULES.filter((m) => permissions[m.key] === level).map(
    (m) => m.label,
  );

/** Settings → Team & access, for school admins. */
export function TeamAccessContent({
  members,
}: Readonly<{ members: TeamMember[] }>) {
  const [editing, setEditing] = useState<TeamMember | null>(null);
  const [signingOut, setSigningOut] = useState<string | null>(null);
  const confirm = useConfirmAction();

  // A lost phone, a shared computer, someone leaving: end every session.
  const signOutEverywhere = async (member: TeamMember) => {
    const ok = await confirm({
      title: `Sign ${member.name} out everywhere?`,
      description:
        "They're signed out on every phone and computer straight away, and have to sign in again. Their login stays on.",
      confirmLabel: "Sign out everywhere",
    });
    if (!ok) return;
    setSigningOut(member.id);
    const res = await signOutMemberEverywhere(member.id);
    setSigningOut(null);
    if ("error" in res) {
      toast.error(res.error);
      return;
    }
    toast.success(
      res.ended === 0
        ? `${member.name} wasn't signed in anywhere we track`
        : `${member.name} is signed out on ${res.ended} ${res.ended === 1 ? "device" : "devices"}`,
    );
  };

  return (
    <>
      <SettingsCard
        icon={ShieldCheck}
        title="Team & access"
        description="Choose what each teacher and accountant can see and change. To add or remove someone, go to Teachers & Staff. School admins always have full access."
        action={
          <Link
            href="/teachers?tab=staff"
            className="flex flex-shrink-0 items-center gap-1.5 h-8 px-3 border rounded-lg text-xs font-medium hover:bg-muted transition-colors"
          >
            <Users className="w-3.5 h-3.5" /> Teachers &amp; Staff
          </Link>
        }
      >
        {members.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No teacher or accountant logins yet. Add them in Teachers &amp;
            Staff and they&apos;ll appear here.
          </p>
        ) : (
          <ul className="divide-y -my-2">
            {members.map((member) => {
              const manage = labelsAt(member.permissions, "manage");
              const view = labelsAt(member.permissions, "view");
              const badge = ROLE_BADGES[member.role];
              return (
                <li
                  key={member.id}
                  className="flex flex-col gap-3 py-3 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold">{member.name}</p>
                      <span
                        className={cn(
                          "px-1.5 py-0.5 rounded text-[10px] font-semibold",
                          badge.className,
                        )}
                      >
                        {badge.label}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {member.customized ? "Custom access" : "Role defaults"}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {member.email}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {manage.length === 0 && view.length === 0
                        ? "No access to any module"
                        : [
                            manage.length && `Can change: ${manage.join(", ")}`,
                            view.length && `Can see: ${view.join(", ")}`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                    </p>
                  </div>
                  <div className="flex flex-shrink-0 flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing(member)}
                      aria-label={`Edit access for ${member.name}`}
                      className="flex items-center gap-1.5 h-8 px-3 border rounded-lg text-xs font-medium hover:bg-muted transition-colors"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" /> Edit access
                    </button>
                    <button
                      type="button"
                      onClick={() => signOutEverywhere(member)}
                      disabled={signingOut === member.id}
                      aria-label={`Sign ${member.name} out everywhere`}
                      className="flex items-center gap-1.5 h-8 px-3 border rounded-lg text-xs font-medium hover:bg-muted transition-colors disabled:opacity-50"
                    >
                      {signingOut === member.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <LogOut className="w-3.5 h-3.5" />
                      )}
                      Sign out everywhere
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SettingsCard>

      {editing && (
        <MemberAccessDialog
          member={editing}
          open
          onOpenChange={(open) => !open && setEditing(null)}
        />
      )}
    </>
  );
}
