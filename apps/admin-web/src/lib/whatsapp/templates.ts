import type { WhatsAppKind } from "@schoolos/db";

/**
 * The messages Kora sends parents. Each one is a WhatsApp "utility" template
 * that has to be approved in Meta's WhatsApp Manager with exactly this name,
 * body and footer before it can be sent (see docs/whatsapp-templates.md).
 *
 * Meta's rules, which the tests check: a body can't start or end with a
 * {{n}}, and values can't contain new lines or tabs (the body itself can).
 * Every message names the school, because they all come from one Kora
 * number.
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
  /** A PDF goes above the message (Meta's "document" header). */
  document?: boolean;
  /**
   * What to send instead when this template can't be used: no PDF could be
   * made, or Meta hasn't approved it. `order` lists, for each of the
   * fallback's {{n}}, which of this template's values goes there.
   */
  fallback?: { template: WhatsAppTemplate; order: number[] };
}

const FOOTER = "Sent by Kora Schools. Reply STOP to unsubscribe.";

/** The school in every example; previews put the real school's name here. */
export const SAMPLE_SCHOOL = "Delhi Public School";

/**
 * The first receipt, text only. Still approved with Meta, so it's the
 * backup when the PDF receipt can't be sent, and older messages in the log
 * were sent with it.
 */
export const TEXT_RECEIPT_TEMPLATE: WhatsAppTemplate = {
  kind: "FEE_RECEIPT",
  name: "kora_fee_receipt",
  label: "Payment receipts",
  when: "As soon as a payment is recorded.",
  body: "Message from {{1}}: we have received ₹{{2}} for {{3}} on {{4}}. Receipt number: {{5}}. Thank you.",
  footer: FOOTER,
  example: [
    SAMPLE_SCHOOL,
    "1,500",
    "Priya Sharma",
    "10 Jun 2026",
    "RCP-2026-00042",
  ],
};

export const WHATSAPP_TEMPLATES: Record<WhatsAppKind, WhatsAppTemplate> = {
  FEE_RECEIPT: {
    kind: "FEE_RECEIPT",
    name: "kora_payment_receipt",
    label: "Payment receipts",
    when: "As soon as a payment is recorded, with the receipt attached as a PDF.",
    body: "Dear Parent,\n\nWe are pleased to confirm that your payment of *₹{{1}}* for *{{2}}* has been successfully received by *{{3}}*.\n\n📅 Payment date: {{4}}\n🧾 Receipt no.: {{5}}\n\nPlease find the receipt attached as a PDF for your records.\n\nThank you.",
    footer: FOOTER,
    example: [
      "1,500",
      "Priya Sharma",
      SAMPLE_SCHOOL,
      "10 Jun 2026",
      "RCP-2026-00042",
    ],
    document: true,
    // The text receipt takes school, amount, student, date, receipt number.
    fallback: { template: TEXT_RECEIPT_TEMPLATE, order: [3, 1, 2, 4, 5] },
  },
  FEE_DUE: {
    kind: "FEE_DUE",
    name: "kora_fee_due",
    label: "Fee due reminders",
    when: "3 days before a bill's due date, if it isn't fully paid.",
    body: "Message from {{1}}: fees of ₹{{2}} for {{3}} are due on {{4}}. Please pay by the due date. If you have already paid, please ignore this message.",
    footer: FOOTER,
    example: [SAMPLE_SCHOOL, "1,500", "Priya Sharma", "10 Jun 2026"],
  },
  FEE_OVERDUE: {
    kind: "FEE_OVERDUE",
    name: "kora_fee_overdue",
    label: "Overdue fee reminders",
    when: "3 days and 10 days after the due date, if still unpaid.",
    body: "Message from {{1}}: fees of ₹{{2}} for {{3}} were due on {{4}} and are still unpaid. Please pay at the earliest. If you have already paid, please ignore this message.",
    footer: FOOTER,
    example: [SAMPLE_SCHOOL, "1,500", "Priya Sharma", "10 Jun 2026"],
  },
  ABSENT: {
    kind: "ABSENT",
    name: "kora_absent",
    label: "Absence alerts",
    when: "At 11 AM on a school day, for students marked absent that day.",
    body: "Message from {{1}}: {{2}} was marked absent on {{3}}. If this is unexpected, please contact the school.",
    footer: FOOTER,
    example: [SAMPLE_SCHOOL, "Priya Sharma", "10 Jun 2026"],
  },
};

/** Every template Meta has approved for Kora, current and backup. */
export const ALL_WHATSAPP_TEMPLATES: WhatsAppTemplate[] = [
  ...Object.values(WHATSAPP_TEMPLATES),
  TEXT_RECEIPT_TEMPLATE,
];

/** The template a message was sent with, by its name in WhatsApp Manager. */
export function templateByName(name: string): WhatsAppTemplate | undefined {
  return ALL_WHATSAPP_TEMPLATES.find((t) => t.name === name);
}

/** A template's values rearranged for its fallback. */
export function fallbackParams(
  template: WhatsAppTemplate,
  params: string[],
): string[] {
  return (template.fallback?.order ?? []).map((n) => params[n - 1] ?? "");
}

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

/**
 * The message as the parent reads it, for previews and the message log.
 * WhatsApp's *bold* marks are dropped: the app shows plain text.
 */
export function renderTemplate(
  template: WhatsAppTemplate,
  params: string[],
): string {
  return template.body
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/\{\{(\d+)\}\}/g, (_, n: string) =>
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
