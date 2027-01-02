import { after } from "next/server";
import type { EnquiryRow } from "@/lib/enquiries";
import { logger } from "@/lib/logger";
import { appUrl, escapeHtml, isMailConfigured, sendMail } from "@/lib/mailer";
import { enquiryEmailRatelimit } from "@/lib/ratelimit";

/**
 * Emails SUPER_ADMIN_EMAIL that someone sent the website's form. Never
 * throws: the enquiry is already saved and on the Enquiries page.
 *
 * Limited to 20 a day, because sign-up codes and password resets go out
 * through the same email account: a flood of made-up enquiries mustn't use up
 * its daily allowance.
 */
export async function emailEnquiry(enquiry: EnquiryRow): Promise<void> {
  try {
    const to = process.env.SUPER_ADMIN_EMAIL?.trim();
    if (!to || !isMailConfigured()) {
      logger.warn("No email about the new enquiry: email isn't set up");
      return;
    }
    if (!(await enquiryEmailRatelimit.limit("all")).success) {
      logger.warn("No email about the new enquiry: today's limit is reached");
      return;
    }

    const rows: [string, string | null][] = [
      ["Name", escapeHtml(enquiry.name)],
      [
        "Phone",
        `<a href="${escapeHtml(enquiry.telHref)}">${escapeHtml(enquiry.phone)}</a>` +
          (enquiry.whatsappHref
            ? ` · <a href="${enquiry.whatsappHref}">WhatsApp</a>`
            : ""),
      ],
      ["Email", enquiry.email && escapeHtml(enquiry.email)],
      ["Town", enquiry.city && escapeHtml(enquiry.city)],
      ["Students", enquiry.studentCount?.toLocaleString("en-IN") ?? null],
      ["Received", enquiry.receivedAt],
    ];

    // sendMail logs a failure itself.
    await sendMail({
      to,
      // One line, whatever they typed.
      subject: `New enquiry: ${enquiry.schoolName.replace(/\s+/g, " ")}`,
      html: `
        <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto;">
          <h2 style="color: #7c3aed;">${escapeHtml(enquiry.schoolName)}</h2>
          <p>They filled in the &ldquo;Book a demo&rdquo; form on the Kora website.</p>
          <table style="border-collapse: collapse; margin: 16px 0;">
            ${rows
              .filter(([, value]) => value)
              .map(
                ([label, value]) =>
                  `<tr><td style="padding: 4px 16px 4px 0; color: #666;">${label}</td><td style="padding: 4px 0;"><strong>${value}</strong></td></tr>`,
              )
              .join("")}
          </table>
          ${
            enquiry.message
              ? `<p style="padding: 12px; background: #f4f4f5; border-radius: 8px; white-space: pre-wrap;">${escapeHtml(enquiry.message)}</p>`
              : ""
          }
          <p><a href="${appUrl()}/enquiries" style="display:inline-block;background:#7c3aed;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;">Open Enquiries</a></p>
        </div>
      `,
    });
  } catch (e) {
    logger.error("Couldn't email about the new enquiry", { error: String(e) });
  }
}

/**
 * The same, after the response has gone out, so the visitor never waits.
 * Outside a request (scripts, tests) this does nothing.
 */
export function emailEnquirySoon(enquiry: EnquiryRow) {
  try {
    after(() => emailEnquiry(enquiry));
  } catch {
    logger.debug("No request to email after; enquiry not emailed");
  }
}
