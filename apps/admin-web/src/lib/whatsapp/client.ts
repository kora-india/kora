import { cleanParam } from "./templates";

/**
 * Sends template messages through Meta's WhatsApp Cloud API. Configured by
 * environment variables only; with any of them missing, WhatsApp is off and
 * nothing is queued or sent.
 */
export interface WhatsAppConfig {
  token: string;
  phoneNumberId: string;
  apiVersion: string;
  language: string;
}

export function whatsappConfig(): WhatsAppConfig | null {
  const token = process.env.WHATSAPP_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneNumberId) return null;
  return {
    token,
    phoneNumberId,
    apiVersion: process.env.WHATSAPP_API_VERSION?.trim() || "v23.0",
    language: process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || "en",
  };
}

export type SendResult =
  | { ok: true; id: string }
  | { ok: false; error: string; retryable: boolean };

/** Sends one approved template to one number. Never throws. */
export async function sendTemplate(
  config: WhatsAppConfig,
  message: { to: string; template: string; params: string[] },
): Promise<SendResult> {
  const url = `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: message.to,
        type: "template",
        template: {
          name: message.template,
          language: { code: config.language },
          components: [
            {
              type: "body",
              parameters: message.params.map((text) => ({
                type: "text",
                text: cleanParam(text),
              })),
            },
          ],
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => null)) as {
      messages?: { id?: string }[];
      error?: {
        message?: string;
        code?: number;
        error_data?: { details?: string };
      };
    } | null;
    const id = data?.messages?.[0]?.id;
    if (res.ok && id) return { ok: true, id };
    const err = data?.error;
    const detail =
      err?.error_data?.details || err?.message || `HTTP ${res.status}`;
    return {
      ok: false,
      error: err?.code ? `${detail} (code ${err.code})` : detail,
      // Rate limits and Meta's own outages are worth another try; a bad
      // number, an unapproved template or a wrong token are not.
      retryable: res.status === 429 || res.status >= 500,
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Network error",
      retryable: true,
    };
  }
}
