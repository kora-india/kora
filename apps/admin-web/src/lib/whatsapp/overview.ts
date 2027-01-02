import { prisma, type WhatsAppKind, type WhatsAppStatus } from "@schoolos/db";
import { resolveTimeZone } from "@/lib/fees/timezone";
import { whatsappConfig } from "./client";
import { formatWhatsAppNumber } from "./phone";
import {
  WHATSAPP_TEMPLATES,
  renderTemplate,
  templateByName,
} from "./templates";

export interface WhatsAppSettings {
  waReceipts: boolean;
  waDueReminders: boolean;
  waOverdueReminders: boolean;
  waAbsenceAlerts: boolean;
}

export interface WhatsAppLogRow {
  id: string;
  kind: WhatsAppKind;
  to: string;
  text: string;
  status: WhatsAppStatus;
  error: string | null;
  createdAt: string;
}

export interface WhatsAppOverview {
  /** Whether Kora's WhatsApp number is set up at all (environment). */
  connected: boolean;
  settings: WhatsAppSettings;
  /** This calendar month, in the school's time zone. */
  month: { total: number; delivered: number; failed: number; skipped: number };
  recent: WhatsAppLogRow[];
}

/** Everything the Settings → WhatsApp page shows, for one school. */
export async function loadWhatsAppOverview(
  schoolId: string,
): Promise<WhatsAppOverview> {
  const school = await prisma.school.findUniqueOrThrow({
    where: { id: schoolId },
    select: {
      timezone: true,
      waReceipts: true,
      waDueReminders: true,
      waOverdueReminders: true,
      waAbsenceAlerts: true,
    },
  });

  // The 1st of this month at midnight in the school's time zone; a few
  // hours either way doesn't matter for a monthly count.
  const ym = new Intl.DateTimeFormat("en-CA", {
    timeZone: resolveTimeZone(school.timezone),
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
  const monthStart = new Date(`${ym}-01T00:00:00+05:30`);

  const [counts, recent] = await Promise.all([
    prisma.whatsAppMessage.groupBy({
      by: ["status"],
      where: { schoolId, createdAt: { gte: monthStart } },
      _count: { _all: true },
    }),
    prisma.whatsAppMessage.findMany({
      where: { schoolId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        kind: true,
        template: true,
        toPhone: true,
        params: true,
        status: true,
        error: true,
        createdAt: true,
      },
    }),
  ]);
  const count = (statuses: WhatsAppStatus[]) =>
    counts
      .filter((c) => statuses.includes(c.status))
      .reduce((sum, c) => sum + c._count._all, 0);

  return {
    connected: whatsappConfig() !== null,
    settings: {
      waReceipts: school.waReceipts,
      waDueReminders: school.waDueReminders,
      waOverdueReminders: school.waOverdueReminders,
      waAbsenceAlerts: school.waAbsenceAlerts,
    },
    month: {
      total: count(["QUEUED", "SENDING", "SENT", "DELIVERED", "READ"]),
      delivered: count(["DELIVERED", "READ"]),
      failed: count(["FAILED"]),
      skipped: count(["SKIPPED"]),
    },
    recent: recent.map((m) => ({
      id: m.id,
      kind: m.kind,
      to: formatWhatsAppNumber(m.toPhone),
      text: renderTemplate(
        templateByName(m.template) ?? WHATSAPP_TEMPLATES[m.kind],
        Array.isArray(m.params) ? m.params.map(String) : [],
      ),
      status: m.status,
      error: m.error,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}
