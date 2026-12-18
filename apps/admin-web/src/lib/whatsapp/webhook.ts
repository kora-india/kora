import { prisma, type WhatsAppStatus } from "@schoolos/db";
import { toWhatsAppNumber } from "./phone";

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
        if (!phone || !text) continue;
        if (STOP_WORDS.has(text)) {
          await prisma.whatsAppOptOut.upsert({
            where: { phone },
            create: { phone },
            update: {},
          });
        } else if (START_WORDS.has(text)) {
          await prisma.whatsAppOptOut.deleteMany({ where: { phone } });
        }
      }
    }
  }
}
