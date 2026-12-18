import crypto from "crypto";
import { NextResponse } from "next/server";
import { createLogger } from "@schoolos/logger";
import { handleWhatsAppWebhook } from "@/lib/whatsapp/webhook";

const logger = createLogger("whatsapp-webhook");

export const dynamic = "force-dynamic";

/**
 * Meta checks the webhook once when it's set up: it sends the verify token
 * chosen in the app dashboard and expects the challenge back.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (
    token &&
    url.searchParams.get("hub.mode") === "subscribe" &&
    url.searchParams.get("hub.verify_token") === token
  ) {
    return new NextResponse(url.searchParams.get("hub.challenge") ?? "", {
      status: 200,
    });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

/** Delivery updates and parents' replies, signed with the app secret. */
export async function POST(req: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return new NextResponse("Unauthorized", { status: 401 });

  const raw = await req.text();
  const signature = req.headers.get("x-hub-signature-256") ?? "";
  const expected = `sha256=${crypto.createHmac("sha256", secret).update(raw).digest("hex")}`;
  if (
    signature.length !== expected.length ||
    !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  ) {
    logger.warn("WhatsApp webhook with a bad signature");
    return new NextResponse("Unauthorized", { status: 401 });
  }

  try {
    await handleWhatsAppWebhook(JSON.parse(raw));
  } catch (e) {
    // Answer 200 anyway: Meta retries failed deliveries for days, and a
    // payload we can't read won't get better.
    logger.error({ err: e }, "Couldn't process a WhatsApp webhook");
  }
  return NextResponse.json({ ok: true });
}
