import * as Sentry from "@sentry/nextjs";
import { createLogger } from "@schoolos/logger";
import { escapeHtml, isMailConfigured, sendMail } from "@/lib/mailer";
import { claimOnce } from "@/lib/redis";

const logger = createLogger("whatsapp");

/** The same problem is emailed at most this often. */
const ALERT_EVERY_SECONDS = 6 * 60 * 60;

/**
 * Tells the platform owner that WhatsApp has stopped sending, for problems
 * only they can fix: payment, the token, the account, a template. Goes to
 * the logs and Sentry every time, and by email to SUPER_ADMIN_EMAIL at most
 * every 6 hours per problem. Never throws.
 */
export async function alertWhatsAppProblem(problem: string, held: number) {
  try {
    logger.error({ problem, held }, "WhatsApp sending is on hold");
    Sentry.captureMessage(`WhatsApp sending is on hold: ${problem}`, "error");

    const to = process.env.SUPER_ADMIN_EMAIL?.trim();
    if (!to || !isMailConfigured()) return;
    const key = `wa-alert:${problem.replace(/\s+/g, " ").slice(0, 120)}`;
    if (!(await claimOnce(key, ALERT_EVERY_SECONDS))) return;

    await sendMail({
      to,
      subject: "Kora: WhatsApp messages to parents are on hold",
      html: `
        <p>Kora stopped sending WhatsApp messages because Meta refused them:</p>
        <p style="padding:12px;background:#f5f5f4;border-radius:8px"><strong>${escapeHtml(problem)}</strong></p>
        <p>${held} message${held === 1 ? " is" : "s are"} waiting. Nothing is lost: once the problem is fixed, they go out with the next daily run, as long as they are less than 3 days old.</p>
        <p>Common fixes:</p>
        <ul>
          <li><strong>Payment problem (code 131042):</strong> add funds or a working card in Meta Business Settings → Billing and payments, for the WhatsApp account.</li>
          <li><strong>Token expired (code 190):</strong> generate a new token for the kora-server system user and update WHATSAPP_TOKEN in Vercel.</li>
          <li><strong>Template problem (codes 1320xx):</strong> check the template's status in WhatsApp Manager → Message templates.</li>
          <li><strong>Too many blocks or reports (code 131048):</strong> check the number's quality rating in WhatsApp Manager, and pause reminders for a while.</li>
        </ul>
        <p>You'll get this email at most every 6 hours while the problem lasts.</p>
      `,
    });
  } catch (e) {
    logger.error({ err: e }, "Couldn't send the WhatsApp alert");
  }
}
