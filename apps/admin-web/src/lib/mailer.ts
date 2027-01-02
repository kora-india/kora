import nodemailer from "nodemailer";
import { logger } from "@/lib/logger";

let transporter: ReturnType<typeof nodemailer.createTransport> | null = null;
let warnedLegacyPassword = false;

/**
 * The one mailer for every email (U5): OTPs, login details, password resets
 * and salary slips.
 *
 * Production sends through Resend's API when RESEND_API_KEY is set. SMTP is
 * the fallback, which the end-to-end tests use to catch mail on a local
 * server. The SMTP password is SMTP_PASSWORD; SMTP_PASS still works but logs
 * a warning.
 */
function smtpPassword() {
  const { SMTP_PASSWORD, SMTP_PASS } = process.env;
  if (!SMTP_PASSWORD && SMTP_PASS && !warnedLegacyPassword) {
    warnedLegacyPassword = true;
    logger.warn("SMTP_PASS is deprecated; rename it to SMTP_PASSWORD");
  }
  return SMTP_PASSWORD || SMTP_PASS;
}

function resendKey() {
  return process.env.RESEND_API_KEY?.trim() || "";
}

function isSmtpConfigured() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER } = process.env;
  return Boolean(SMTP_HOST && SMTP_PORT && SMTP_USER && smtpPassword());
}

export function isMailConfigured() {
  return Boolean(resendKey()) || isSmtpConfigured();
}

function getTransporter() {
  if (transporter) return transporter;

  const { SMTP_HOST, SMTP_PORT, SMTP_USER } = process.env;
  if (!isSmtpConfigured()) {
    throw new Error(
      "Email is not configured — set RESEND_API_KEY, or SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASSWORD",
    );
  }

  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: Number(SMTP_PORT) === 465,
    auth: { user: SMTP_USER, pass: smtpPassword() },
  });
  return transporter;
}

/**
 * Who emails come from. The address's domain must be verified in Resend
 * (koraschools.in). EMAIL_FROM wins; SMTP_FROM is the older name.
 */
function fromAddress() {
  return (
    process.env.EMAIL_FROM?.trim() ||
    process.env.SMTP_FROM?.trim() ||
    (resendKey() ? "" : process.env.SMTP_USER) ||
    "Kora <no-reply@koraschools.in>"
  );
}

/**
 * Where replies go. koraschools.in can't receive mail yet, so without this
 * a reply to no-reply@ would bounce. Optional.
 */
function replyTo() {
  return process.env.EMAIL_REPLY_TO?.trim() || undefined;
}

const RESEND_URL = "https://api.resend.com/emails";

async function sendWithResend(options: {
  from: string;
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
}) {
  const res = await fetch(RESEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: options.from,
      to: [options.to],
      subject: options.subject,
      html: options.html,
      ...(options.replyTo ? { reply_to: options.replyTo } : {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    // Resend explains itself in `message`, e.g. an unverified domain.
    const body = (await res.json().catch(() => null)) as {
      message?: string;
    } | null;
    throw new Error(
      `Resend ${res.status}: ${body?.message || res.statusText || "request failed"}`,
    );
  }
}

export async function sendMail(options: {
  to: string;
  subject: string;
  html: string;
}) {
  const from = fromAddress();
  try {
    if (resendKey()) {
      await sendWithResend({ ...options, from, replyTo: replyTo() });
    } else {
      await getTransporter().sendMail({
        from,
        to: options.to,
        subject: options.subject,
        html: options.html,
        ...(replyTo() ? { replyTo: replyTo() } : {}),
      });
    }
    return { success: true };
  } catch (e: any) {
    logger.error("Failed to send email", {
      error: e.message,
      to: options.to,
      subject: options.subject,
    });
    return { success: false, error: e.message };
  }
}

/** Where people sign in: this app's address, without a trailing slash. */
export function appUrl() {
  return (
    process.env.NEXTAUTH_URL ||
    process.env.AUTH_URL ||
    "http://localhost:3000"
  ).replace(/\/$/, "");
}

/** Names come from forms, so they're escaped before going into an email. */
export function escapeHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * A new teacher's or accountant's sign-in details. The password is
 * temporary: Kora makes them choose their own the first time they sign in.
 */
export async function sendLoginDetailsEmail(details: {
  to: string;
  name: string;
  schoolName: string;
  role: "teacher" | "accountant";
  tempPassword: string;
  reactivated?: boolean;
}) {
  const name = escapeHtml(details.name);
  const school = escapeHtml(details.schoolName);
  const email = escapeHtml(details.to);
  const loginUrl = `${appUrl()}/login`;
  const intro = details.reactivated
    ? `${school} has turned your Kora login back on.`
    : `${school} has added you to Kora as ${details.role === "teacher" ? "a teacher" : "an accountant"}.`;

  return sendMail({
    to: details.to,
    subject: `Your Kora login for ${details.schoolName}`,
    html: `
      <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
        <h2 style="color: #7c3aed;">Welcome to Kora, ${name}</h2>
        <p>${intro} Sign in with:</p>
        <table style="border-collapse: collapse; margin: 16px 0;">
          <tr><td style="padding: 4px 16px 4px 0; color: #666;">Email</td><td style="padding: 4px 0;"><strong>${email}</strong></td></tr>
          <tr><td style="padding: 4px 16px 4px 0; color: #666;">Temporary password</td><td style="padding: 4px 0;"><code style="font-size: 15px; background: #f4f4f5; padding: 2px 6px; border-radius: 4px;">${escapeHtml(details.tempPassword)}</code></td></tr>
        </table>
        <p><a href="${loginUrl}" style="display:inline-block;background:#7c3aed;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;">Sign in to Kora</a></p>
        <p>When you sign in, Kora will ask you to choose your own password. Until then, keep this email private.</p>
        <p style="color:#666;font-size:13px;">Weren't expecting this? Contact your school's office.</p>
      </div>
    `,
  });
}

export async function sendPasswordResetEmail(to: string, resetUrl: string) {
  if (process.env.NODE_ENV === "development") {
    console.log("\n==============================================");
    console.log("🔒 Password Reset Link (Development Mode)");
    console.log("==============================================");
    console.log(`URL: ${resetUrl}`);
    console.log("==============================================\n");
  }

  return sendMail({
    to,
    subject: "Reset your Kora password",
    html: `
      <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
        <h2 style="color: #7c3aed;">Reset your password</h2>
        <p>We received a request to reset the password for your Kora account.</p>
        <p><a href="${resetUrl}" style="display:inline-block;background:#7c3aed;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;">Reset Password</a></p>
        <p style="color:#666;font-size:13px;">This link expires in 1 hour. If you didn't request this, you can safely ignore this email.</p>
      </div>
    `,
  });
}
