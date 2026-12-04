/**
 * Adds a sign-in event to the school's activity log (apps/admin-web
 * lib/activity.ts writes the rest). Never throws, so it can't block a login.
 */
export async function recordAuthEvent(
  user: {
    id: string;
    name?: string | null;
    role: string;
    schoolId: string | null;
  },
  action: string,
  summary: string,
  request?: { ip: string | null; userAgent: string | null },
) {
  try {
    const { prisma } = await import("@schoolos/db");
    await prisma.activityLog.create({
      data: {
        schoolId: user.schoolId,
        actorId: user.id,
        actorName: user.name || "Unknown",
        actorRole: user.role,
        action,
        module: "auth",
        summary,
        entityType: "User",
        entityId: user.id,
        ip: request?.ip ?? null,
        userAgent: request?.userAgent?.slice(0, 300) ?? null,
      },
    });
  } catch (e) {
    console.error("Activity log write failed", action, String(e));
  }
}
