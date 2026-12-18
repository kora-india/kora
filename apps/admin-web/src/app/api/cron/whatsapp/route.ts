import crypto from "crypto";
import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { createLogger } from "@schoolos/logger";
import { runDailyWhatsApp } from "@/lib/whatsapp/notify";

const cronLogger = createLogger("cron-whatsapp");

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily at 11 AM India time (vercel.json): fee reminders and absence alerts
 * for schools that switched them on, then anything still queued.
 */
export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    cronLogger.error("CRON_SECRET is not configured. Failing closed.");
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const authHeader = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${cronSecret}`;
  if (
    authHeader.length !== expected.length ||
    !crypto.timingSafeEqual(Buffer.from(authHeader), Buffer.from(expected))
  ) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  try {
    const result = await runDailyWhatsApp();
    cronLogger.info(result, "WhatsApp daily run finished");
    return NextResponse.json({ success: true, ...result });
  } catch (e) {
    Sentry.captureException(e);
    cronLogger.error({ err: e }, "WhatsApp daily run failed");
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
