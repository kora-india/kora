import { after } from "next/server";
import { prisma, type WhatsAppKind } from "@schoolos/db";
import { createLogger } from "@schoolos/logger";
import { sendTemplate, whatsappConfig } from "./client";
import { toWhatsAppNumber } from "./phone";
import { WHATSAPP_TEMPLATES, cleanParam } from "./templates";

const logger = createLogger("whatsapp");

/** Tries per message before it's marked failed. */
export const MAX_ATTEMPTS = 3;
/** Messages sent at the same time. Meta allows far more; this is gentle. */
const CONCURRENCY = 8;

export interface OutgoingMessage {
  schoolId: string;
  studentId?: string | null;
  kind: WhatsAppKind;
  /** The parent's number as the school typed it. */
  phone: string | null | undefined;
  /** What the message is about; the same key is never queued twice. */
  dedupeKey: string;
  params: string[];
}

/**
 * Puts messages in the queue and returns the ids of the new ones. A message
 * whose key is already queued (or sent) for the school is left alone, so a
 * retried payment or a cron run twice never messages a parent twice. A
 * number that isn't an Indian mobile is logged as skipped, so the school
 * can see whose number needs fixing.
 */
export async function queueMessages(
  messages: OutgoingMessage[],
): Promise<string[]> {
  if (messages.length === 0) return [];
  const rows = messages.map((m) => {
    const template = WHATSAPP_TEMPLATES[m.kind];
    const phone = toWhatsAppNumber(m.phone);
    return {
      schoolId: m.schoolId,
      studentId: m.studentId ?? null,
      kind: m.kind,
      toPhone: phone ?? (m.phone ?? "").replace(/\D/g, "").slice(0, 20),
      template: template.name,
      params: m.params.map(cleanParam),
      dedupeKey: m.dedupeKey,
      status: phone ? ("QUEUED" as const) : ("SKIPPED" as const),
      error: phone ? null : "Not a valid Indian mobile number",
    };
  });
  await prisma.whatsAppMessage.createMany({ data: rows, skipDuplicates: true });

  // createMany doesn't return ids; read back the ones this call queued.
  const bySchool = new Map<string, string[]>();
  for (const r of rows) {
    if (r.status !== "QUEUED") continue;
    bySchool.set(r.schoolId, [
      ...(bySchool.get(r.schoolId) ?? []),
      r.dedupeKey,
    ]);
  }
  const ids: string[] = [];
  for (const [schoolId, keys] of bySchool) {
    const found = await prisma.whatsAppMessage.findMany({
      where: {
        schoolId,
        dedupeKey: { in: keys },
        status: "QUEUED",
        attempts: 0,
      },
      select: { id: true },
    });
    ids.push(...found.map((f) => f.id));
  }
  return ids;
}

/**
 * Sends queued messages: the given ones, or the oldest waiting ones. Each is
 * claimed first (QUEUED → SENDING), so two senders never send the same
 * message. Stops starting new sends after `budgetMs`; whatever is left stays
 * queued for the next run.
 */
export async function sendQueued(
  options: { ids?: string[]; limit?: number; budgetMs?: number } = {},
): Promise<{ sent: number; failed: number; skipped: number }> {
  const result = { sent: 0, failed: 0, skipped: 0 };
  const config = whatsappConfig();
  if (!config) return result;
  const deadline = Date.now() + (options.budgetMs ?? 45_000);

  const rows = await prisma.whatsAppMessage.findMany({
    where: {
      status: "QUEUED",
      attempts: { lt: MAX_ATTEMPTS },
      ...(options.ids ? { id: { in: options.ids } } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: options.limit ?? 500,
    select: {
      id: true,
      toPhone: true,
      template: true,
      params: true,
      attempts: true,
    },
  });
  if (rows.length === 0) return result;

  const optedOut = new Set(
    (
      await prisma.whatsAppOptOut.findMany({
        where: { phone: { in: [...new Set(rows.map((r) => r.toPhone))] } },
        select: { phone: true },
      })
    ).map((o) => o.phone),
  );

  const sendOne = async (row: (typeof rows)[number]) => {
    const claimed = await prisma.whatsAppMessage.updateMany({
      where: { id: row.id, status: "QUEUED" },
      data: { status: "SENDING", attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) return;

    if (optedOut.has(row.toPhone)) {
      await prisma.whatsAppMessage.update({
        where: { id: row.id },
        data: { status: "SKIPPED", error: "The parent replied STOP" },
      });
      result.skipped++;
      return;
    }

    const res = await sendTemplate(config, {
      to: row.toPhone,
      template: row.template,
      params: Array.isArray(row.params) ? row.params.map(String) : [],
    });
    if (res.ok) {
      await prisma.whatsAppMessage.update({
        where: { id: row.id },
        data: {
          status: "SENT",
          providerId: res.id,
          sentAt: new Date(),
          error: null,
        },
      });
      result.sent++;
      return;
    }
    const retry = res.retryable && row.attempts + 1 < MAX_ATTEMPTS;
    await prisma.whatsAppMessage.update({
      where: { id: row.id },
      data: {
        status: retry ? "QUEUED" : "FAILED",
        error: res.error.slice(0, 500),
      },
    });
    if (!retry) result.failed++;
    logger.warn(
      { messageId: row.id, error: res.error, retry },
      "WhatsApp send failed",
    );
  };

  for (let i = 0; i < rows.length; i += CONCURRENCY) {
    if (Date.now() > deadline) break;
    await Promise.all(rows.slice(i, i + CONCURRENCY).map(sendOne));
  }
  return result;
}

/**
 * Sends the given messages after the response has gone out, so a payment
 * screen never waits on WhatsApp. Outside a request (scripts, tests) this
 * does nothing: the daily run sends whatever is still queued.
 */
export function sendSoon(ids: string[]) {
  if (ids.length === 0 || !whatsappConfig()) return;
  try {
    after(async () => {
      try {
        await sendQueued({ ids });
      } catch (e) {
        logger.error({ err: e }, "WhatsApp background send failed");
      }
    });
  } catch {
    logger.debug(
      { count: ids.length },
      "No request to send after; left queued",
    );
  }
}
