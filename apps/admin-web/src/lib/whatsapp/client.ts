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

/**
 * What a failed send means for the rest of the queue:
 * - retry: Meta is busy or briefly down; try this message again later.
 * - message: something about this message or this parent (not on WhatsApp,
 *   bad value); trying again won't help.
 * - template: the template itself is missing, paused or disabled; hold every
 *   message that uses it.
 * - account: the number or the account can't send at all (payment, token,
 *   locked account, too many blocks); hold everything.
 */
export type SendFailure = "retry" | "message" | "template" | "account";

export type SendResult =
  | { ok: true; id: string }
  | { ok: false; error: string; code?: number; failure: SendFailure };

/** Meta's error codes, from developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes. */
const RETRY_CODES = new Set([
  1, // unknown API error
  2, // API temporarily unavailable
  4, // app rate limit
  80007, // WhatsApp account rate limit
  130429, // throughput limit
  131000, // something went wrong
  131016, // service unavailable
  131056, // too many messages to the same parent
  133004, // server temporarily unavailable
]);
const TEMPLATE_CODES = new Set([
  132000, // wrong number of values
  132001, // template doesn't exist (or not in this language)
  132005, // text too long once filled in
  132007, // breaks formatting policy
  132012, // value in the wrong format
  132015, // paused for low quality
  132016, // disabled for low quality
]);
const ACCOUNT_CODES = new Set([
  0, // authentication
  3, // capability missing
  10, // permission denied
  190, // token expired or revoked
  368, // temporarily blocked for a policy violation
  131031, // account locked
  131037, // display name not approved yet
  131042, // payment problem
  131048, // too many recent messages blocked or reported
  133010, // phone number not registered
]);

export function classifyFailure(status: number, code?: number): SendFailure {
  if (code !== undefined) {
    if (RETRY_CODES.has(code)) return "retry";
    if (TEMPLATE_CODES.has(code)) return "template";
    if (ACCOUNT_CODES.has(code) || (code >= 200 && code <= 299))
      return "account";
  }
  if (status === 401 || status === 403) return "account";
  if (status === 429 || status >= 500) return "retry";
  return "message";
}

async function postMessage(
  config: WhatsAppConfig,
  payload: Record<string, unknown>,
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
        ...payload,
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
      error: err?.code !== undefined ? `${detail} (code ${err.code})` : detail,
      ...(err?.code !== undefined ? { code: err.code } : {}),
      failure: classifyFailure(res.status, err?.code),
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Network error",
      failure: "retry",
    };
  }
}

/** A file uploaded to Meta, to go above a template as its document. */
export interface WhatsAppDocument {
  id: string;
  filename: string;
}

/**
 * Sends one approved template to one number, with a document above it when
 * the template has one. Never throws.
 */
export function sendTemplate(
  config: WhatsAppConfig,
  message: {
    to: string;
    template: string;
    params: string[];
    document?: WhatsAppDocument;
  },
): Promise<SendResult> {
  return postMessage(config, {
    to: message.to,
    type: "template",
    template: {
      name: message.template,
      language: { code: config.language },
      components: [
        ...(message.document
          ? [
              {
                type: "header",
                parameters: [
                  {
                    type: "document",
                    document: {
                      id: message.document.id,
                      filename: message.document.filename,
                    },
                  },
                ],
              },
            ]
          : []),
        {
          type: "body",
          parameters: message.params.map((text) => ({
            type: "text",
            text: cleanParam(text),
          })),
        },
      ],
    },
  });
}

/**
 * Uploads a file for a message. Meta keeps it for 30 days; the id it returns
 * goes in the message. Never throws.
 */
export async function uploadMedia(
  config: WhatsAppConfig,
  file: { bytes: Uint8Array; filename: string; type: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", file.type);
  form.append(
    "file",
    // A copy, so the Blob gets a plain ArrayBuffer.
    new Blob([new Uint8Array(file.bytes)], { type: file.type }),
    file.filename,
  );
  try {
    const res = await fetch(
      `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/media`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${config.token}` },
        body: form,
        signal: AbortSignal.timeout(20_000),
      },
    );
    const data = (await res.json().catch(() => null)) as {
      id?: string;
      error?: { message?: string; code?: number };
    } | null;
    if (res.ok && data?.id) return { ok: true, id: data.id };
    const err = data?.error;
    return {
      ok: false,
      error: `${err?.message || `HTTP ${res.status}`}${err?.code !== undefined ? ` (code ${err.code})` : ""}`,
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Network error",
    };
  }
}

/**
 * Sends plain text. WhatsApp only allows this within 24 hours of the parent
 * messaging us, and it's free then; used for replies. Never throws.
 */
export function sendText(
  config: WhatsAppConfig,
  to: string,
  body: string,
): Promise<SendResult> {
  return postMessage(config, {
    to,
    type: "text",
    text: { body, preview_url: false },
  });
}

/** Meta's limit for a number that hasn't been checked yet. */
export const DEFAULT_DAILY_LIMIT = 250;
const LIMIT_CACHE_MS = 60 * 60 * 1000;
let cachedLimit: {
  phoneNumberId: string;
  value: number;
  until: number;
} | null = null;

/** "TIER_250" → 250, "TIER_2K" → 2000, "TIER_UNLIMITED" → Infinity. */
export function parseMessagingTier(tier: unknown): number | null {
  if (typeof tier !== "string") return null;
  if (tier === "TIER_UNLIMITED") return Infinity;
  const m = /^TIER_(\d+)(K)?$/.exec(tier);
  return m ? Number(m[1]) * (m[2] ? 1000 : 1) : null;
}

/**
 * How many different people the number may start conversations with in 24
 * hours. Meta starts a new number at 250 and raises it as messages go out
 * without complaints; this asks Meta (cached for an hour), and falls back to
 * 250 if Meta can't be asked. WHATSAPP_DAILY_LIMIT overrides it.
 */
export async function dailyRecipientLimit(
  config: WhatsAppConfig,
): Promise<number> {
  const override = Number(process.env.WHATSAPP_DAILY_LIMIT);
  if (Number.isFinite(override) && override > 0) return override;
  if (
    cachedLimit?.phoneNumberId === config.phoneNumberId &&
    cachedLimit.until > Date.now()
  ) {
    return cachedLimit.value;
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}?fields=whatsapp_business_manager_messaging_limit`,
      {
        headers: { Authorization: `Bearer ${config.token}` },
        signal: AbortSignal.timeout(10_000),
      },
    );
    const data = (await res.json().catch(() => null)) as {
      whatsapp_business_manager_messaging_limit?: string;
    } | null;
    const value = parseMessagingTier(
      data?.whatsapp_business_manager_messaging_limit,
    );
    if (value !== null) {
      cachedLimit = {
        phoneNumberId: config.phoneNumberId,
        value,
        until: Date.now() + LIMIT_CACHE_MS,
      };
      return value;
    }
  } catch {
    // Fall through to the safe default.
  }
  return DEFAULT_DAILY_LIMIT;
}

/** For tests. */
export function resetDailyLimitCache() {
  cachedLimit = null;
}
