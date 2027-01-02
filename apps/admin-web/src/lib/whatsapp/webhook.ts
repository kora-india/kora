import { prisma, type WhatsAppStatus } from "@schoolos/db";
import { createLogger } from "@schoolos/logger";
import { claimOnce } from "@/lib/redis";
import { sendText, whatsappConfig } from "./client";
import { formatWhatsAppNumber, toWhatsAppNumber } from "./phone";

const logger = createLogger("whatsapp-webhook");

/** Replies a parent gets. WhatsApp lets us answer free within 24 hours. */
export const REPLIES = {
  stopped:
    "Done. You won't get any more messages from Kora Schools. If this was a mistake, reply START.",
  started:
    "Messages from Kora Schools are back on. Reply STOP at any time to turn them off.",
  unread: (school: string, phone: string | null) =>
    `This number only sends automatic updates, so replies here aren't read. For anything about your child, please contact ${school} directly${phone ? ` on ${phone}` : ""}. Reply STOP to stop these messages.`,
};
/** Message types that never get an answer. */
const NO_REPLY_TYPES = new Set(["reaction", "system"]);

/** Replies that opt a parent out, or back in. Compared in upper case. */
const STOP_WORDS = new Set([
  "STOP",
  "STOP ALL",
  "UNSUBSCRIBE",
  "CANCEL",
  "बंद",
  "BAND",
]);
const START_WORDS = new Set(["START", "UNSTOP", "SUBSCRIBE"]);

/**
 * A delivery update only moves a message forward (sent → delivered →
 * read); updates can arrive out of order. A failure can follow "sent".
 */
const MOVES_FROM: Record<string, WhatsAppStatus[]> = {
  sent: ["SENDING", "QUEUED"],
  delivered: ["SENDING", "QUEUED", "SENT"],
  read: ["SENDING", "QUEUED", "SENT", "DELIVERED"],
  failed: ["SENDING", "QUEUED", "SENT"],
};

interface WebhookPayload {
  entry?: {
    changes?: {
      value?: {
        statuses?: {
          id?: string;
          status?: string;
          timestamp?: string;
          errors?: { title?: string; message?: string; code?: number }[];
        }[];
        messages?: {
          from?: string;
          type?: string;
          text?: { body?: string };
          button?: { text?: string };
        }[];
      };
    }[];
  }[];
}

/** Applies what Meta reported: delivery updates and STOP/START replies. */
export async function handleWhatsAppWebhook(payload: WebhookPayload) {
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};

      for (const s of value.statuses ?? []) {
        const from = s.status ? MOVES_FROM[s.status] : undefined;
        if (!s.id || !from) continue;
        const at = s.timestamp
          ? new Date(Number(s.timestamp) * 1000)
          : new Date();
        const err = s.errors?.[0];
        await prisma.whatsAppMessage.updateMany({
          where: { providerId: s.id, status: { in: from } },
          data:
            s.status === "sent"
              ? { status: "SENT", sentAt: at }
              : s.status === "delivered"
                ? { status: "DELIVERED", deliveredAt: at }
                : s.status === "read"
                  ? { status: "READ", readAt: at }
                  : {
                      status: "FAILED",
                      error: (
                        [
                          err?.title || err?.message,
                          err?.code ? `(code ${err.code})` : "",
                        ]
                          .filter(Boolean)
                          .join(" ") || "WhatsApp couldn't deliver it"
                      ).slice(0, 500),
                    },
        });
      }

      for (const m of value.messages ?? []) {
        const phone = toWhatsAppNumber(m.from);
        const text = (m.text?.body ?? m.button?.text ?? "")
          .trim()
          .toUpperCase();
        if (!phone || NO_REPLY_TYPES.has(m.type ?? "")) continue;
        if (STOP_WORDS.has(text)) {
          await prisma.whatsAppOptOut.upsert({
            where: { phone },
            create: { phone },
            update: {},
          });
          await reply(phone, REPLIES.stopped);
        } else if (START_WORDS.has(text)) {
          await prisma.whatsAppOptOut.deleteMany({ where: { phone } });
          await reply(phone, REPLIES.started);
        } else if (await claimOnce(`wa-unread-reply:${phone}`, 24 * 60 * 60)) {
          // Anything else: say once a day that nobody reads this number,
          // and whom to contact instead.
          const last = await prisma.whatsAppMessage.findFirst({
            where: { toPhone: phone },
            orderBy: { createdAt: "desc" },
            select: { school: { select: { name: true, phone: true } } },
          });
          const schoolPhone = toWhatsAppNumber(last?.school.phone);
          await reply(
            phone,
            REPLIES.unread(
              last?.school.name ?? "your school",
              schoolPhone
                ? formatWhatsAppNumber(schoolPhone)
                : last?.school.phone?.trim() || null,
            ),
          );
        }
      }
    }
  }
}

/** Answers a parent; a failed answer is logged, never thrown. */
async function reply(phone: string, body: string) {
  const config = whatsappConfig();
  if (!config) return;
  const res = await sendText(config, phone, body);
  if (!res.ok) {
    logger.warn({ error: res.error }, "Couldn't reply to a parent on WhatsApp");
  }
}
