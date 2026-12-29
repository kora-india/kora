import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { createLogger } from "@schoolos/logger";
import { isValidWebhookSignature } from "@/lib/razorpay";
import { handleRazorpayEvent, type RazorpayEvent } from "@/lib/autopay";

const logger = createLogger("razorpay-webhook");

/**
 * Razorpay's AutoPay events: charges, failed charges, pauses and
 * cancellations. Set up in Razorpay → Settings → Webhooks with this URL, the
 * subscription.* events, and RAZORPAY_WEBHOOK_SECRET as the secret.
 * A failure answers 500 so Razorpay sends the event again.
 */
export async function POST(req: Request) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    logger.error("RAZORPAY_WEBHOOK_SECRET is not set; refusing the event");
    return NextResponse.json({ error: "Not configured" }, { status: 500 });
  }
  const body = await req.text();
  const signature = req.headers.get("x-razorpay-signature") ?? "";
  if (!signature || !isValidWebhookSignature(body, signature, secret)) {
    logger.warn("Razorpay webhook with a bad signature");
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  let event: RazorpayEvent;
  try {
    event = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  try {
    const outcome = await handleRazorpayEvent(event);
    logger.info({ event: event.event, outcome }, "Razorpay event handled");
    return NextResponse.json({ ok: true, outcome });
  } catch (error) {
    logger.error({ err: error, event: event.event }, "Razorpay event failed");
    Sentry.captureException(error, {
      tags: { service: "razorpay", action: "webhook" },
    });
    return NextResponse.json({ error: "Try again" }, { status: 500 });
  }
}
