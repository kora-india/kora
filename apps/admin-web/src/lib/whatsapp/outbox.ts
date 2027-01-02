import { after } from "next/server";
import { prisma, type WhatsAppKind } from "@schoolos/db";
import { createLogger } from "@schoolos/logger";
import { alertWhatsAppProblem } from "./alerts";
import {
  dailyRecipientLimit,
  sendTemplate,
  whatsappConfig,
  type WhatsAppDocument,
} from "./client";
import { receiptDocument } from "./documents";
import { toWhatsAppNumber } from "./phone";
import {
  WHATSAPP_TEMPLATES,
  cleanParam,
  fallbackParams,
  templateByName,
} from "./templates";

const logger = createLogger("whatsapp");

/** Tries per message before it's marked failed. */
export const MAX_ATTEMPTS = 3;
/** Messages sent at the same time. Meta allows far more; this is gentle. */
const CONCURRENCY = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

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

export interface SendSummary {
  sent: number;
  failed: number;
  skipped: number;
  /** Left queued for later: over Meta's daily limit, or on hold. */
  deferred: number;
  /** Why sending stopped, when Meta refused for the whole account or a template. */
  held?: string;
}

/**
 * Sends queued messages: the given ones, or the oldest waiting ones. Each is
 * claimed first (QUEUED → SENDING), so two senders never send the same
 * message. Stops starting new sends after `budgetMs`; whatever is left stays
 * queued for the next run.
 *
 * Stays within Meta's limit on how many different people the number may
 * message in 24 hours; the rest waits for the next run. If Meta refuses for
 * a reason that would fail every message (payment, token, a paused
 * template), the message goes back in the queue without using up a try,
 * sending stops, and the platform owner is told.
 */
export async function sendQueued(
  options: { ids?: string[]; limit?: number; budgetMs?: number } = {},
): Promise<SendSummary> {
  const result: SendSummary = { sent: 0, failed: 0, skipped: 0, deferred: 0 };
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
      schoolId: true,
      dedupeKey: true,
      kind: true,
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

  // Meta counts different people messaged in the last 24 hours. Someone
  // already messaged today costs nothing extra; a new person takes a slot.
  const limit = await dailyRecipientLimit(config);
  const now = Date.now();
  const messagedToday = new Set(
    (
      await prisma.whatsAppMessage.findMany({
        where: {
          status: { in: ["SENDING", "SENT", "DELIVERED", "READ"] },
          // Bounds the scan; nothing older than that is still being sent.
          createdAt: { gte: new Date(now - 4 * DAY_MS) },
          OR: [
            { sentAt: { gte: new Date(now - DAY_MS) } },
            { status: "SENDING" },
          ],
        },
        select: { toPhone: true },
        distinct: ["toPhone"],
      })
    ).map((m) => m.toPhone),
  );
  const planned: typeof rows = [];
  for (const row of rows) {
    if (optedOut.has(row.toPhone) || messagedToday.has(row.toPhone)) {
      planned.push(row);
    } else if (messagedToday.size < limit) {
      messagedToday.add(row.toPhone);
      planned.push(row);
    } else {
      result.deferred++;
    }
  }
  if (result.deferred > 0) {
    logger.info(
      { limit, deferred: result.deferred },
      "WhatsApp daily limit reached; the rest waits for the next run",
    );
  }

  let heldForAccount: string | null = null;
  const heldTemplates = new Map<string, string>();
  // Templates Meta refused in this run that have a fallback: the rest of the
  // run uses the fallback straight away.
  const unusable = new Set<string>();
  let heldCount = 0;

  const sendOne = async (row: (typeof rows)[number]) => {
    if (heldForAccount || heldTemplates.has(row.template)) {
      result.deferred++;
      heldCount++;
      return;
    }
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

    // A receipt goes with its PDF. Without one, or if Meta hasn't approved
    // the PDF template, the text receipt goes instead.
    const params = Array.isArray(row.params) ? row.params.map(String) : [];
    const template = templateByName(row.template);
    const fallback = template?.fallback;
    let send: {
      template: string;
      params: string[];
      document?: WhatsAppDocument;
    } = { template: row.template, params };
    const switchToFallback = () => {
      send = {
        template: fallback!.template.name,
        params: fallbackParams(template!, params),
      };
    };
    if (template?.document) {
      const document =
        fallback && unusable.has(template.name)
          ? null
          : row.kind === "FEE_RECEIPT"
            ? await receiptDocument(config, row)
            : null;
      if (document) send.document = document;
      else if (fallback) switchToFallback();
    }
    let res = await sendTemplate(config, { to: row.toPhone, ...send });
    if (
      !res.ok &&
      res.failure === "template" &&
      fallback &&
      send.template === template!.name
    ) {
      unusable.add(template!.name);
      logger.warn(
        { template: template!.name, error: res.error },
        "Meta refused the template; sending its fallback",
      );
      switchToFallback();
      res = await sendTemplate(config, { to: row.toPhone, ...send });
    }
    if (res.ok) {
      await prisma.whatsAppMessage.update({
        where: { id: row.id },
        data: {
          status: "SENT",
          providerId: res.id,
          sentAt: new Date(),
          error: null,
          // The log shows what the parent actually got.
          ...(send.template !== row.template
            ? { template: send.template, params: send.params }
            : {}),
        },
      });
      result.sent++;
      return;
    }

    if (res.failure === "account" || res.failure === "template") {
      // Not this message's fault: put it back without using up a try.
      await prisma.whatsAppMessage.update({
        where: { id: row.id },
        data: {
          status: "QUEUED",
          attempts: { decrement: 1 },
          error: `On hold: ${res.error}`.slice(0, 500),
        },
      });
      if (res.failure === "account") heldForAccount ??= res.error;
      else heldTemplates.set(row.template, res.error);
      result.deferred++;
      heldCount++;
      return;
    }

    const retry = res.failure === "retry" && row.attempts + 1 < MAX_ATTEMPTS;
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

  let i = 0;
  for (; i < planned.length; i += CONCURRENCY) {
    if (Date.now() > deadline || heldForAccount) break;
    await Promise.all(planned.slice(i, i + CONCURRENCY).map(sendOne));
  }
  if (heldForAccount) {
    // Whatever wasn't started waits too.
    const left = Math.max(0, planned.length - i);
    result.deferred += left;
    heldCount += left;
  }

  const problem =
    heldForAccount ??
    (heldTemplates.size > 0
      ? [...heldTemplates].map(([t, e]) => `${t}: ${e}`).join("; ")
      : null);
  if (problem) {
    result.held = problem;
    await alertWhatsAppProblem(problem, heldCount);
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
