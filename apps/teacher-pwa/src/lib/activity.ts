import { headers } from "next/headers";
import { prisma } from "@schoolos/db";
import { clientIpFromHeaders } from "@schoolos/utils";

/**
 * Adds a row to the school's activity log, which admins read in the admin
 * app (its ledger's Activity tab), as admin-web's logActivity does. Never
 * throws: the change it records is already saved.
 */
export async function logActivity(
  actor: { id: string; name?: string | null; role: string; schoolId: string },
  entry: {
    action: string;
    module: string;
    summary: string;
    entityType?: string;
    entityId?: string;
  },
): Promise<void> {
  try {
    const h = await headers();
    const ip = clientIpFromHeaders(h);
    await prisma.activityLog.create({
      data: {
        schoolId: actor.schoolId,
        actorId: actor.id,
        actorName: actor.name || "Unknown",
        actorRole: actor.role,
        action: entry.action,
        module: entry.module,
        summary: entry.summary.slice(0, 500),
        entityType: entry.entityType ?? null,
        entityId: entry.entityId ?? null,
        ip: ip === "unknown" ? null : ip,
        userAgent: h.get("user-agent")?.slice(0, 300) || null,
      },
    });
  } catch (e) {
    console.error("Activity log write failed", entry.action, String(e));
  }
}
