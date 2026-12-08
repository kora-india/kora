"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@schoolos/auth";
import {
  endSession,
  endUserSessions,
  listUserSessions,
  sessionKeyOf,
  sessionTrackingEnabled,
} from "@schoolos/auth/sessions";
import { prisma } from "@schoolos/db";
import { isError, requireSchoolAdmin } from "@/lib/auth-guard";
import { logActivity } from "@/lib/activity";

/**
 * "Where you're signed in": a person's own sessions, and an admin's
 * "sign out everywhere" for a teacher's or accountant's login.
 */

export interface DeviceSession {
  /** A short name for the session; never the session id itself. */
  key: string;
  device: string;
  /** "password" or "google". */
  method: string;
  createdAt: number;
  lastSeenAt: number;
  current: boolean;
}

async function me() {
  const session = await auth();
  if (!session?.user?.id) return null;
  return { user: session.user, currentKey: session.sessionKey ?? null };
}

export async function getMySessions(): Promise<
  { tracked: boolean; sessions: DeviceSession[] } | { error: string }
> {
  const self = await me();
  if (!self) return { error: "Unauthorized" };
  if (!sessionTrackingEnabled()) return { tracked: false, sessions: [] };
  const records = await listUserSessions(self.user.id);
  return {
    tracked: true,
    sessions: records.map((r) => {
      const key = sessionKeyOf(r.sid);
      return {
        key,
        device: r.device,
        method: r.method,
        createdAt: r.createdAt,
        lastSeenAt: r.lastSeenAt,
        current: key === self.currentKey,
      };
    }),
  };
}

/** Signs out one of your own sessions. `current` says it was this device. */
export async function signOutMySession(
  key: string,
): Promise<{ success: true; current: boolean } | { error: string }> {
  const self = await me();
  if (!self) return { error: "Unauthorized" };
  if (typeof key !== "string" || !key) return { error: "Invalid request" };
  const match = (await listUserSessions(self.user.id)).find(
    (r) => sessionKeyOf(r.sid) === key,
  );
  // Already gone counts as done.
  if (match) await endSession(match.sid);
  revalidatePath("/settings/account");
  return { success: true, current: key === self.currentKey };
}

/** Signs you out everywhere except this device. */
export async function signOutOtherSessions(): Promise<
  { success: true; ended: number } | { error: string }
> {
  const self = await me();
  if (!self) return { error: "Unauthorized" };
  const records = await listUserSessions(self.user.id);
  const keep = records.find((r) => sessionKeyOf(r.sid) === self.currentKey);
  const others = records.filter((r) => r !== keep);
  await endUserSessions(self.user.id, { keep: keep?.sid });
  revalidatePath("/settings/account");
  return { success: true, ended: others.length };
}

/**
 * A school admin signs a teacher or accountant out on every device: a lost
 * phone, a shared computer, someone leaving.
 */
export async function signOutMemberEverywhere(
  userId: string,
): Promise<{ success: true; ended: number } | { error: string }> {
  const admin = await requireSchoolAdmin();
  if (isError(admin)) return admin;
  if (typeof userId !== "string" || !userId)
    return { error: "Invalid request" };

  const member = await prisma.user.findFirst({
    where: {
      id: userId,
      schoolId: admin.schoolId,
      role: { in: ["TEACHER", "ACCOUNTANT"] },
    },
    select: { id: true, name: true },
  });
  if (!member) return { error: "That login isn't in your school" };

  const ended = (await listUserSessions(member.id)).length;
  await endUserSessions(member.id);
  await logActivity(admin, {
    action: "auth.sign_out_everywhere",
    module: "auth",
    summary: `Signed ${member.name} out on every device`,
    entityType: "User",
    entityId: member.id,
  });
  return { success: true, ended };
}
