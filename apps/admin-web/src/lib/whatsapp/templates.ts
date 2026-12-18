import type { WhatsAppKind } from "@schoolos/db";

/**
 * The messages Kora sends parents. Each one is a WhatsApp "utility" template
 * that has to be approved in Meta's WhatsApp Manager with exactly this name,
 * body and footer before it can be sent (see docs/whatsapp-templates.md).
 *
 * Meta's rules, which the tests check: a body can't start or end with a
 * {{n}}, and values can't contain new lines or tabs. Every message names the
 * school first, because they all come from one Kora number.
 */
export interface WhatsAppTemplate {
  kind: WhatsAppKind;
  /** The template name in WhatsApp Manager. */
  name: string;
  /** What the school admin sees this message called. */
  label: string;
  /** When it goes out, in a sentence. */
  when: string;
  body: string;
  footer: string;
  /** Example values for {{1}}, {{2}}…, used for Meta's review and previews. */
  example: string[];
}

const FOOTER = "Sent by Kora Schools. Reply STOP to unsubscribe.";

export const WHATSAPP_TEMPLATES: Record<WhatsAppKind, WhatsAppTemplate> = {
  FEE_RECEIPT: {
    kind: "FEE_RECEIPT",
    name: "kora_fee_receipt",
    label: "Payment receipts",
    when: "As soon as a payment is recorded.",
    body: "Message from {{1}}: we have received ₹{{2}} for {{3}} on {{4}}. Receipt number: {{5}}. Thank you.",
    footer: FOOTER,
    example: [
      "Delhi Public School",
      "1,500",
      "Priya Sharma",
      "10 Jun 2026",
      "RCP-2026-00042",
    ],
  },
  FEE_DUE: {
    kind: "FEE_DUE",
    name: "kora_fee_due",
    label: "Fee due reminders",
    when: "3 days before a bill's due date, if it isn't fully paid.",
    body: "Message from {{1}}: fees of ₹{{2}} for {{3}} are due on {{4}}. Please pay by the due date. If you have already paid, please ignore this message.",
    footer: FOOTER,
    example: ["Delhi Public School", "1,500", "Priya Sharma", "10 Jun 2026"],
  },
  FEE_OVERDUE: {
    kind: "FEE_OVERDUE",
    name: "kora_fee_overdue",
    label: "Overdue fee reminders",
    when: "3 days and 10 days after the due date, if still unpaid.",
    body: "Message from {{1}}: fees of ₹{{2}} for {{3}} were due on {{4}} and are still unpaid. Please pay at the earliest. If you have already paid, please ignore this message.",
    footer: FOOTER,
    example: ["Delhi Public School", "1,500", "Priya Sharma", "10 Jun 2026"],
  },
  ABSENT: {
    kind: "ABSENT",
    name: "kora_absent",
    label: "Absence alerts",
    when: "At 11 AM on a school day, for students marked absent that day.",
    body: "Message from {{1}}: {{2}} was marked absent on {{3}}. If this is unexpected, please contact the school.",
    footer: FOOTER,
    example: ["Delhi Public School", "Priya Sharma", "10 Jun 2026"],
  },
};

/** How many {{n}} values a template body takes. */
export function paramCount(body: string): number {
  return new Set(body.match(/\{\{\d+\}\}/g) ?? []).size;
}

/**
 * Makes a value safe for a template: WhatsApp rejects new lines, tabs and
 * runs of more than four spaces, and an empty value.
 */
export function cleanParam(value: string): string {
  const cleaned = value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, 120);
  return cleaned || "-";
}

/** The message as the parent reads it, for previews and the message log. */
export function renderTemplate(
  template: WhatsAppTemplate,
  params: string[],
): string {
  return template.body.replace(/\{\{(\d+)\}\}/g, (_, n: string) =>
    cleanParam(params[Number(n) - 1] ?? ""),
  );
}

/** ₹ amounts the way Indian readers write them: 1,50,000 and 1,500.50. */
export function formatRupees(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/** "10 Jun 2026" for a date in the school's time zone. */
export function formatMessageDate(date: Date, timeZone = "UTC"): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}
