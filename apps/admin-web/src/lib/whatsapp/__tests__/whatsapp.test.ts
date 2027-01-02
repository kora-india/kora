import crypto from "crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

import { prisma, purgeSchool } from "@schoolos/db";
import { auth } from "@schoolos/auth";
import { FULL_ACCESS } from "@schoolos/types";
import { allocatePayment } from "@/lib/actions/fee-allocator";
import { updateWhatsAppSettings } from "@/lib/actions/whatsapp";
import { GET as cronGet } from "@/app/api/cron/whatsapp/route";
import {
  GET as webhookGet,
  POST as webhookPost,
} from "@/app/api/whatsapp/webhook/route";
import * as Sentry from "@sentry/nextjs";
import {
  classifyFailure,
  dailyRecipientLimit,
  parseMessagingTier,
  resetDailyLimitCache,
  sendTemplate,
  whatsappConfig,
} from "../client";
import { dailyMessagesForSchool, runDailyWhatsApp } from "../notify";
import { queueMessages, sendQueued } from "../outbox";
import { loadWhatsAppOverview } from "../overview";
import { REPLIES } from "../webhook";
import { formatWhatsAppNumber, toWhatsAppNumber } from "../phone";
import {
  ALL_WHATSAPP_TEMPLATES,
  SAMPLE_SCHOOL,
  WHATSAPP_TEMPLATES,
  cleanParam,
  fallbackParams,
  formatMessageDate,
  formatRupees,
  paramCount,
  renderTemplate,
} from "../templates";
import {
  receiptPdfFileName,
  renderReceiptPdf,
} from "@/lib/receipts/receipt-pdf";
import type { FeeReceiptData } from "@/lib/actions/fee-allocator";
import { PDFDocument } from "pdf-lib";

const realFetch = globalThis.fetch;
/** Meta's API, faked: every send succeeds with a fresh id. */
const metaCalls: { url: string; body: any }[] = [];
let wamidSeq = 0;
/** Unique per run, since WhatsApp ids are unique in the table. */
const runId = Math.random().toString(36).slice(2, 8);
const okResponse = () =>
  new Response(
    JSON.stringify({ messages: [{ id: `wamid.${runId}.${++wamidSeq}` }] }),
    {
      status: 200,
    },
  );
/** Meta's answer to a send; gets the message that was sent. */
let metaResponse: (body: any) => Response = okResponse;
/** Files uploaded to Meta (receipt PDFs). */
const mediaUploads: { filename: string; type: string; bytes: Uint8Array }[] =
  [];
/** What Meta says the number's daily limit is. */
let metaTier = "TIER_250";

function useFakeMeta() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith("https://graph.facebook.com/")) {
        return realFetch(input, init);
      }
      if (!init?.method || init.method === "GET") {
        return new Response(
          JSON.stringify({
            whatsapp_business_manager_messaging_limit: metaTier,
          }),
        );
      }
      if (url.endsWith("/media")) {
        const file = (init?.body as FormData).get("file") as File;
        mediaUploads.push({
          filename: file.name,
          type: file.type,
          bytes: new Uint8Array(await file.arrayBuffer()),
        });
        return new Response(
          JSON.stringify({ id: `media.${runId}.${mediaUploads.length}` }),
        );
      }
      const body = JSON.parse(String(init?.body));
      metaCalls.push({ url, body });
      return metaResponse(body);
    }),
  );
}

function connectWhatsApp() {
  vi.stubEnv("WHATSAPP_TOKEN", "test-token");
  vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "1234567890");
}

// ---------------------------------------------------------------------------
// No database
// ---------------------------------------------------------------------------

describe("phone numbers", () => {
  it("turns what schools type into WhatsApp's form", () => {
    for (const raw of [
      "9876543210",
      "98765 43210",
      "+91 98765 43210",
      "+91-98765-43210",
      "091 98765 43210",
      "0091 9876543210",
      "09876543210",
      "919876543210",
    ]) {
      expect(toWhatsAppNumber(raw), raw).toBe("919876543210");
    }
  });

  it("refuses landlines, short numbers and blanks", () => {
    for (const raw of [
      "",
      null,
      undefined,
      "12345",
      "011 2345 6789",
      "5876543210",
      "98765432101",
    ]) {
      expect(toWhatsAppNumber(raw as string), String(raw)).toBeNull();
    }
  });

  it("prints a number readably", () => {
    expect(formatWhatsAppNumber("919876543210")).toBe("+91 98765 43210");
  });
});

describe("templates", () => {
  for (const t of ALL_WHATSAPP_TEMPLATES) {
    it(`${t.name} follows Meta's rules`, () => {
      // A variable can't start or end the body; Meta rejects the template.
      expect(t.body.trimStart().startsWith("{{")).toBe(false);
      expect(t.body.trimEnd().endsWith("}}")).toBe(false);
      // New lines are fine in the body, but no tabs or runs of blank lines.
      expect(t.body).not.toMatch(/\t|\n{3,}/);
      expect(t.body.length).toBeLessThanOrEqual(1024);
      expect(t.footer.length).toBeLessThanOrEqual(60);
      expect(t.name).toMatch(/^[a-z0-9_]+$/);
      // Numbered 1..n with an example for each.
      const n = paramCount(t.body);
      expect(t.example).toHaveLength(n);
      for (let i = 1; i <= n; i++) expect(t.body).toContain(`{{${i}}}`);
      // Every message names the school, since every school shares one number.
      expect(t.example).toContain(SAMPLE_SCHOOL);
      // A fallback gets every value it needs, in its own order.
      if (t.fallback) {
        expect(t.fallback.order).toHaveLength(
          paramCount(t.fallback.template.body),
        );
        expect(fallbackParams(t, t.example)).toEqual(
          t.fallback.template.example,
        );
      }
    });
  }

  it("match what's submitted to Meta (docs/whatsapp-templates.md)", () => {
    const doc = readFileSync(
      path.resolve(__dirname, "../../../../../../docs/whatsapp-templates.md"),
      "utf8",
    );
    for (const t of ALL_WHATSAPP_TEMPLATES) {
      const section = doc.split(`## ${t.name}\n`)[1]?.split("\n## ")[0] ?? "";
      expect(section, t.name).toContain("```\n" + t.body + "\n```");
      expect(section, t.name).toContain("```\n" + t.footer + "\n```");
      t.example.forEach((v, i) =>
        expect(section).toContain(`{{${i + 1}}} ${v}`),
      );
    }
  });

  it("makes values safe and fills them in", () => {
    expect(cleanParam("  Priya\n\tSharma     K  ")).toBe("Priya Sharma K");
    expect(cleanParam("   ")).toBe("-");
    expect(
      renderTemplate(WHATSAPP_TEMPLATES.ABSENT, [
        "DPS",
        "Priya",
        "10 Jun 2026",
      ]),
    ).toBe(
      "Message from DPS: Priya was marked absent on 10 Jun 2026. If this is unexpected, please contact the school.",
    );
  });

  it("shows the PDF receipt as plain text, line by line", () => {
    const text = renderTemplate(WHATSAPP_TEMPLATES.FEE_RECEIPT, [
      "2,500",
      "Yash",
      "DPS",
      "2 Jan 2027",
      "RCP-1",
    ]);
    expect(text).toContain("your payment of ₹2,500 for Yash has been");
    expect(text).toContain("\n🧾 Receipt no.: RCP-1\n");
    expect(text).not.toContain("*");
  });

  it("writes rupees and dates the Indian way", () => {
    expect(formatRupees(150000)).toBe("1,50,000");
    expect(formatRupees(1500.5)).toBe("1,500.50");
    expect(formatMessageDate(new Date("2026-06-10T00:00:00Z"), "UTC")).toBe(
      "10 Jun 2026",
    );
  });
});

describe("the receipt PDF", () => {
  const receipt = {
    schoolName: "Sunrise Public School",
    schoolAddress: "12 Park Road, Jamshedpur",
    schoolContact: "98765 00000",
    timestamp: "2 Jan 2027, 11:52 AM",
    receiptNo: "RCP-2027-00038",
    regNo: "ADM-117",
    rollNumber: "14",
    studentName: "Yash Choudhary",
    className: "Class 5 - A",
    items: [{ head: "Tuition fee", amount: 2500 }],
    total: 2500,
    amountPaid: 2500,
    paidForMonths: "January 2027",
    paymentType: "UPI",
    generatedBy: "Anita",
    isPartial: false,
    documentType: "OFFICIAL_RECEIPT",
    monthTotalBilled: 2500,
    monthTotalPaid: 2500,
    monthRemainingDue: 0,
    outstandingBefore: 2500,
    remainingOutstanding: 0,
    paymentStatus: "PAID_IN_FULL",
    paymentStatusText: "PAID IN FULL",
    monthAllocations: Array.from({ length: 40 }, (_, i) => ({
      chargeId: `c${i}`,
      month: `Month ${i + 1}`,
      feeDue: 2500,
      previouslyPaid: 0,
      paidNow: 2500,
      balanceDue: 0,
      status: "PAID" as const,
    })),
  } satisfies FeeReceiptData;

  it("draws a receipt, across pages when it's long", async () => {
    const bytes = await renderReceiptPdf(receipt);
    expect(Buffer.from(bytes.slice(0, 5)).toString("latin1")).toBe("%PDF-");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getTitle()).toBe("Fee receipt RCP-2027-00038");
    expect(bytes.length).toBeLessThan(100_000); // only the letters used
  });

  it("won't draw a name the font can't, so the text receipt goes", async () => {
    await expect(
      renderReceiptPdf({ ...receipt, studentName: "अमन कुमार" }),
    ).rejects.toThrow("can't draw");
  });

  it("names the file after the receipt", () => {
    expect(receiptPdfFileName("RCP-2026-00042")).toBe(
      "Receipt-RCP-2026-00042.pdf",
    );
    expect(receiptPdfFileName("RCP/26 #7")).toBe("Receipt-RCP-26-7.pdf");
    expect(receiptPdfFileName("")).toBe("Receipt-payment.pdf");
  });
});

describe("the Cloud API client", () => {
  beforeEach(() => {
    metaCalls.length = 0;
    useFakeMeta();
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("is off until both settings are present", () => {
    vi.stubEnv("WHATSAPP_TOKEN", "");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "");
    expect(whatsappConfig()).toBeNull();
    connectWhatsApp();
    expect(whatsappConfig()).toMatchObject({
      phoneNumberId: "1234567890",
      language: "en",
    });
  });

  it("sends a template with its values", async () => {
    connectWhatsApp();
    const res = await sendTemplate(whatsappConfig()!, {
      to: "919876543210",
      template: "kora_absent",
      params: ["DPS", "Priya\nSharma", "10 Jun 2026"],
    });
    expect(res).toEqual({ ok: true, id: `wamid.${runId}.${wamidSeq}` });
    expect(metaCalls[0].url).toBe(
      "https://graph.facebook.com/v23.0/1234567890/messages",
    );
    expect(metaCalls[0].body).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "919876543210",
      type: "template",
      template: {
        name: "kora_absent",
        language: { code: "en" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: "DPS" },
              { type: "text", text: "Priya Sharma" },
              { type: "text", text: "10 Jun 2026" },
            ],
          },
        ],
      },
    });
  });

  it("retries Meta's outages but not a bad request", async () => {
    connectWhatsApp();
    const config = whatsappConfig()!;
    const msg = {
      to: "919876543210",
      template: "kora_absent",
      params: ["a", "b", "c"],
    };

    metaResponse = () =>
      new Response(
        JSON.stringify({
          error: { message: "Template name does not exist", code: 132001 },
        }),
        { status: 400 },
      );
    expect(await sendTemplate(config, msg)).toEqual({
      ok: false,
      error: "Template name does not exist (code 132001)",
      code: 132001,
      failure: "template",
    });

    metaResponse = () => new Response("oops", { status: 503 });
    expect(await sendTemplate(config, msg)).toMatchObject({
      ok: false,
      failure: "retry",
    });
    metaResponse = okResponse;
  });

  it("reads Meta's error codes", () => {
    // Busy or briefly down: try again.
    expect(classifyFailure(400, 130429)).toBe("retry");
    expect(classifyFailure(400, 131056)).toBe("retry");
    expect(classifyFailure(503)).toBe("retry");
    // The whole account can't send.
    expect(classifyFailure(400, 131042)).toBe("account");
    expect(classifyFailure(401, 190)).toBe("account");
    expect(classifyFailure(400, 131048)).toBe("account");
    expect(classifyFailure(403)).toBe("account");
    // The template is broken.
    expect(classifyFailure(400, 132015)).toBe("template");
    // Just this parent or this message.
    expect(classifyFailure(400, 131026)).toBe("message");
    expect(classifyFailure(400, 100)).toBe("message");
  });

  it("knows the number's daily limit", async () => {
    connectWhatsApp();
    expect(parseMessagingTier("TIER_250")).toBe(250);
    expect(parseMessagingTier("TIER_2K")).toBe(2000);
    expect(parseMessagingTier("TIER_100K")).toBe(100_000);
    expect(parseMessagingTier("TIER_UNLIMITED")).toBe(Infinity);
    expect(parseMessagingTier("nonsense")).toBeNull();

    resetDailyLimitCache();
    metaTier = "TIER_2K";
    expect(await dailyRecipientLimit(whatsappConfig()!)).toBe(2000);
    metaTier = "TIER_10K"; // cached for an hour
    expect(await dailyRecipientLimit(whatsappConfig()!)).toBe(2000);
    vi.stubEnv("WHATSAPP_DAILY_LIMIT", "40");
    expect(await dailyRecipientLimit(whatsappConfig()!)).toBe(40);
    vi.stubEnv("WHATSAPP_DAILY_LIMIT", "");

    resetDailyLimitCache();
    metaTier = "garbled";
    expect(await dailyRecipientLimit(whatsappConfig()!)).toBe(250);
    metaTier = "TIER_250";
    resetDailyLimitCache();
  });
});

// ---------------------------------------------------------------------------
// With the database
// ---------------------------------------------------------------------------

const tag = Math.random().toString(36).slice(2, 8);
const schoolId = `wa-${tag}`;
const otherSchoolId = `wa-other-${tag}`;
const ids: Record<string, string> = {};
/** 7 June 2026, 11:30 AM in India: the daily run's "today". */
const NOW = new Date("2026-06-07T06:00:00Z");
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const signInAs = (id: string, role: string) =>
  vi.mocked(auth).mockResolvedValue({
    user: { id, schoolId, role, name: "Tester" },
  } as any);

describe("messages to parents", () => {
  beforeAll(async () => {
    for (const id of [schoolId, otherSchoolId]) {
      await prisma.school.create({
        data: {
          id,
          name: id === schoolId ? "Sunrise Public School" : "Other School",
          subdomain: id,
          plan: "PRO",
          waReceipts: true,
          waDueReminders: true,
          waOverdueReminders: true,
          waAbsenceAlerts: true,
        },
      });
    }
    const admin = await prisma.user.create({
      data: {
        email: `admin-${tag}@test.com`,
        name: "Admin",
        password: "x",
        role: "SCHOOL_ADMIN",
        schoolId,
      },
    });
    ids.admin = admin.id;
    ids.accountant = (
      await prisma.user.create({
        data: {
          email: `acc-${tag}@test.com`,
          name: "Accountant",
          password: "x",
          role: "ACCOUNTANT",
          schoolId,
          permissions: FULL_ACCESS as any,
        },
      })
    ).id;
    ids.teacher = (
      await prisma.user.create({
        data: {
          email: `teacher-${tag}@test.com`,
          name: "Teacher",
          password: "x",
          role: "TEACHER",
          schoolId,
        },
      })
    ).id;

    for (const school of [schoolId, otherSchoolId]) {
      const session = await prisma.academicSession.create({
        data: {
          schoolId: school,
          name: "2026-27",
          startDate: day("2026-04-01"),
          endDate: day("2027-03-31"),
          isCurrent: true,
        },
      });
      const klass = await prisma.class.create({
        data: { schoolId: school, name: "Grade 5", grade: 5 },
      });
      const section = await prisma.section.create({
        data: { schoolId: school, classId: klass.id, name: "A" },
      });
      const component = await prisma.feeComponent.create({
        data: {
          schoolId: school,
          name: "Tuition",
          amount: 1000,
          frequency: "MONTHLY",
        },
      });
      ids[`${school}:session`] = session.id;
      ids[`${school}:class`] = klass.id;
      ids[`${school}:section`] = section.id;
      ids[`${school}:component`] = component.id;
    }

    let n = 0;
    const student = async (
      key: string,
      name: string,
      phone: string,
      school = schoolId,
      isActive = true,
    ) => {
      ids[key] = (
        await prisma.student.create({
          data: {
            schoolId: school,
            classId: ids[`${school}:class`],
            sectionId: ids[`${school}:section`],
            name,
            rollNumber: String(++n),
            admissionNumber: `WA-${tag}-${n}`,
            parentName: `Parent of ${name}`,
            parentPhone: phone,
            isActive,
          },
        })
      ).id;
    };
    await student("priya", "Priya Sharma", "+91 98765 43210");
    await student("rahul", "Rahul Verma", "98765 11111");
    await student("aman", "Aman Gupta", "011 2345 6789"); // a Delhi landline
    await student("left", "Left School", "98765 22222", schoolId, false);
    await student("elsewhere", "Other Kid", "98765 33333", otherSchoolId);

    let period = 0;
    const charge = async (
      studentKey: string,
      due: string,
      status: "PENDING" | "PARTIAL" | "OVERDUE" | "PAID",
      items: { amount: number; paid?: number; waived?: boolean }[],
      school = schoolId,
    ) => {
      const c = await prisma.feeCharge.create({
        data: {
          schoolId: school,
          studentId: ids[studentKey],
          sessionId: ids[`${school}:session`],
          title: `Bill ${++period}`,
          periodKey: `P${period}`,
          dueDate: day(due),
          status,
        },
      });
      for (const [i, it] of items.entries()) {
        const component =
          i === 0
            ? ids[`${school}:component`]
            : (
                await prisma.feeComponent.create({
                  data: {
                    schoolId: school,
                    name: `Extra ${period}-${i}`,
                    amount: it.amount,
                    frequency: "MONTHLY",
                  },
                })
              ).id;
        await prisma.feeChargeItem.create({
          data: {
            chargeId: c.id,
            componentId: component,
            amount: it.amount,
            paidAmount: it.paid ?? 0,
            status: it.waived
              ? "WAIVED"
              : (it.paid ?? 0) >= it.amount
                ? "PAID"
                : (it.paid ?? 0) > 0
                  ? "PARTIAL"
                  : "PENDING",
          },
        });
      }
      return c.id;
    };
    // Due in 3 days (10 June): Priya owes 1,000 + 500 - 200 paid; the waived item doesn't count.
    ids.priyaDue = await charge("priya", "2026-06-10", "PARTIAL", [
      { amount: 1000 },
      { amount: 500, paid: 200 },
      { amount: 300, waived: true },
    ]);
    // Rahul's 10 June bill is paid: no reminder.
    await charge("rahul", "2026-06-10", "PAID", [{ amount: 1000, paid: 1000 }]);
    // Overdue: 3 days late (4 June) and 10 days late (28 May) remind; 5 days late doesn't.
    await charge("rahul", "2026-06-04", "OVERDUE", [{ amount: 1000 }]);
    await charge("priya", "2026-05-28", "OVERDUE", [{ amount: 800 }]);
    await charge("priya", "2026-06-02", "OVERDUE", [{ amount: 700 }]);
    // A student who left, and another school's student, both owe on 10 June.
    await charge("left", "2026-06-10", "PENDING", [{ amount: 1000 }]);
    await charge(
      "elsewhere",
      "2026-06-10",
      "PENDING",
      [{ amount: 1000 }],
      otherSchoolId,
    );
    // A bill to pay during the test, in parts.
    ids.payBill = await charge("rahul", "2026-07-10", "PENDING", [
      { amount: 2000 },
    ]);

    const mark = (
      studentKey: string,
      status: "ABSENT" | "PRESENT",
      date = "2026-06-07",
      school = schoolId,
    ) =>
      prisma.attendance.create({
        data: {
          schoolId: school,
          studentId: ids[studentKey],
          classId: ids[`${school}:class`],
          sectionId: ids[`${school}:section`],
          date: day(date),
          status,
          markedById: ids.admin,
        },
      });
    await mark("priya", "ABSENT");
    await mark("rahul", "PRESENT");
    await mark("aman", "ABSENT");
    await mark("priya", "ABSENT", "2026-06-06"); // yesterday: not today's alert
  });

  afterAll(async () => {
    await prisma.whatsAppOptOut.deleteMany({
      where: {
        phone: {
          in: ["919876543210", "919876511111", "919876522222", "919876533333"],
        },
      },
    });
    for (const id of [schoolId, otherSchoolId]) await purgeSchool(prisma, id);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    metaCalls.length = 0;
    useFakeMeta();
    connectWhatsApp();
  });

  it("picks today's reminders and absences by the school's calendar", async () => {
    const school = await prisma.school.findUniqueOrThrow({
      where: { id: schoolId },
    });
    const msgs = await dailyMessagesForSchool(school, NOW);
    const summary = msgs
      .map(
        (m) =>
          `${m.kind} ${m.dedupeKey.split(":")[0]} ${m.params.slice(1).join(" | ")}`,
      )
      .sort();
    expect(summary).toEqual(
      [
        "ABSENT absent Aman Gupta | 7 Jun 2026",
        "ABSENT absent Priya Sharma | 7 Jun 2026",
        "FEE_DUE due 1,300 | Priya Sharma | 10 Jun 2026",
        "FEE_OVERDUE overdue 1,000 | Rahul Verma | 4 Jun 2026",
        "FEE_OVERDUE overdue 800 | Priya Sharma | 28 May 2026",
      ].sort(),
    );
    expect(msgs.every((m) => m.schoolId === schoolId)).toBe(true);
    expect(msgs.every((m) => m.params[0] === "Sunrise Public School")).toBe(
      true,
    );
  });

  it("sends nothing a school hasn't switched on", async () => {
    const school = await prisma.school.findUniqueOrThrow({
      where: { id: schoolId },
    });
    const msgs = await dailyMessagesForSchool(
      {
        ...school,
        waDueReminders: false,
        waOverdueReminders: false,
        waAbsenceAlerts: false,
      },
      NOW,
    );
    expect(msgs).toEqual([]);
  });

  it("the daily run queues and sends once, however often it runs", async () => {
    const first = await runDailyWhatsApp(NOW);
    // Aman's number is a landline: logged as not sent.
    expect(first).toMatchObject({ sent: first.queued, failed: 0 });
    const ours = await prisma.whatsAppMessage.findMany({ where: { schoolId } });
    expect(ours).toHaveLength(5);
    const aman = ours.find((m) => m.studentId === ids.aman)!;
    expect(aman).toMatchObject({
      status: "SKIPPED",
      error: "Not a valid Indian mobile number",
    });
    expect(ours.filter((m) => m.status === "SENT")).toHaveLength(4);
    expect(metaCalls.map((c) => c.body.to)).not.toContain("911123456789");

    const sends = metaCalls.length;
    const again = await runDailyWhatsApp(NOW);
    expect(again).toMatchObject({ queued: 0, sent: 0 });
    expect(metaCalls.length).toBe(sends);
    expect(await prisma.whatsAppMessage.count({ where: { schoolId } })).toBe(5);
  });

  it("does nothing while WhatsApp isn't connected", async () => {
    vi.stubEnv("WHATSAPP_TOKEN", "");
    expect(await runDailyWhatsApp(new Date("2026-06-08T06:00:00Z"))).toEqual({
      queued: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      deferred: 0,
    });
    expect(metaCalls).toHaveLength(0);
  });

  it("sends the parent a receipt for a payment", async () => {
    signInAs(ids.accountant, "ACCOUNTANT");
    const res = await allocatePayment({
      studentId: ids.rahul,
      monthPayments: [{ chargeId: ids.payBill, amount: 1000 }],
      method: "CASH",
    });
    if (!("success" in res) || !res.success)
      throw new Error(JSON.stringify(res));
    const msg = await prisma.whatsAppMessage.findFirstOrThrow({
      where: { schoolId, kind: "FEE_RECEIPT", studentId: ids.rahul },
    });
    // Outside a request it waits in the queue; the app sends it straight after.
    expect(msg).toMatchObject({
      status: "QUEUED",
      toPhone: "919876511111",
      template: "kora_payment_receipt",
    });
    expect(msg.params).toEqual([
      "1,000",
      "Rahul Verma",
      "Sunrise Public School",
      formatMessageDate(new Date(), "Asia/Kolkata"),
      res.receiptNo,
    ]);
    mediaUploads.length = 0;
    await sendQueued({ ids: [msg.id] });

    // The receipt's PDF goes to Meta first, then the message that carries it.
    expect(mediaUploads).toHaveLength(1);
    const filename = `Receipt-${res.receiptNo}.pdf`;
    expect(mediaUploads[0]).toMatchObject({
      filename,
      type: "application/pdf",
    });
    expect(
      Buffer.from(mediaUploads[0].bytes.slice(0, 5)).toString("latin1"),
    ).toBe("%PDF-");
    expect(metaCalls).toHaveLength(1);
    const template = metaCalls[0].body.template;
    expect(template.name).toBe("kora_payment_receipt");
    expect(template.components[0]).toEqual({
      type: "header",
      parameters: [
        {
          type: "document",
          document: { id: `media.${runId}.1`, filename },
        },
      ],
    });
    expect(template.components[1].parameters.map((p: any) => p.text)).toEqual(
      msg.params,
    );
  });

  it("sends the text receipt when there's no PDF, or Meta hasn't approved it", async () => {
    const params = [
      "700",
      "Priya Sharma",
      "Sunrise Public School",
      "3 Jul 2026",
      "RCP-OLD-1",
    ];
    const textParams = [
      "Sunrise Public School",
      "700",
      "Priya Sharma",
      "3 Jul 2026",
      "RCP-OLD-1",
    ];
    const sentWith = async (id: string) =>
      prisma.whatsAppMessage.findUniqueOrThrow({ where: { id } });

    // No saved receipt for this payment, so no PDF.
    const [noPdf] = await queueMessages([
      {
        schoolId,
        kind: "FEE_RECEIPT",
        phone: "98765 44441",
        dedupeKey: "receipt:no-such-payment",
        params,
      },
    ]);
    mediaUploads.length = 0;
    await sendQueued({ ids: [noPdf] });
    expect(mediaUploads).toHaveLength(0);
    expect(metaCalls.at(-1)!.body.template.name).toBe("kora_fee_receipt");
    expect(metaCalls.at(-1)!.body.template.components).toHaveLength(1);
    // The log shows what the parent actually got.
    expect(await sentWith(noPdf)).toMatchObject({
      status: "SENT",
      template: "kora_fee_receipt",
      params: textParams,
    });

    // Meta doesn't have the PDF template (not approved yet): the text one goes.
    signInAs(ids.accountant, "ACCOUNTANT");
    const paid = await allocatePayment({
      studentId: ids.rahul,
      monthPayments: [{ chargeId: ids.payBill, amount: 100 }],
      method: "CASH",
    });
    if (!("success" in paid) || !paid.success)
      throw new Error(JSON.stringify(paid));
    const msg = await prisma.whatsAppMessage.findFirstOrThrow({
      where: {
        schoolId,
        dedupeKey: { contains: "receipt:" },
        status: "QUEUED",
      },
      orderBy: { createdAt: "desc" },
    });
    metaCalls.length = 0;
    metaResponse = (body) =>
      body.template?.name === "kora_payment_receipt"
        ? new Response(
            JSON.stringify({
              error: { message: "Template name does not exist", code: 132001 },
            }),
            { status: 400 },
          )
        : okResponse();
    try {
      expect(await sendQueued({ ids: [msg.id] })).toMatchObject({ sent: 1 });
    } finally {
      metaResponse = okResponse;
    }
    expect(metaCalls.map((c) => c.body.template.name)).toEqual([
      "kora_payment_receipt",
      "kora_fee_receipt",
    ]);
    expect(await sentWith(msg.id)).toMatchObject({
      status: "SENT",
      template: "kora_fee_receipt",
    });
  });

  it("doesn't queue receipts the school switched off", async () => {
    await prisma.school.update({
      where: { id: schoolId },
      data: { waReceipts: false },
    });
    signInAs(ids.accountant, "ACCOUNTANT");
    const bill = await prisma.feeCharge.create({
      data: {
        schoolId,
        studentId: ids.priya,
        sessionId: ids[`${schoolId}:session`],
        title: "Off bill",
        periodKey: "OFF",
        dueDate: day("2026-08-10"),
        items: {
          create: { componentId: ids[`${schoolId}:component`], amount: 400 },
        },
      },
    });
    const before = await prisma.whatsAppMessage.count({
      where: { schoolId, kind: "FEE_RECEIPT" },
    });
    const res = await allocatePayment({
      studentId: ids.priya,
      monthPayments: [{ chargeId: bill.id, amount: 400 }],
      method: "CASH",
    });
    expect(res).toMatchObject({ success: true });
    expect(
      await prisma.whatsAppMessage.count({
        where: { schoolId, kind: "FEE_RECEIPT" },
      }),
    ).toBe(before);
    await prisma.school.update({
      where: { id: schoolId },
      data: { waReceipts: true },
    });
  });

  it("retries an outage and gives up on a bad request", async () => {
    const [id] = await queueMessages([
      {
        schoolId,
        studentId: ids.rahul,
        kind: "ABSENT",
        phone: "98765 11111",
        dedupeKey: "test:retry",
        params: ["Sunrise Public School", "Rahul Verma", "1 Jul 2026"],
      },
    ]);
    metaResponse = () => new Response("down", { status: 503 });
    await sendQueued({ ids: [id] });
    expect(
      await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({
      status: "QUEUED",
      attempts: 1,
    });
    metaResponse = () =>
      new Response(
        JSON.stringify({ error: { message: "Invalid parameter", code: 100 } }),
        {
          status: 400,
        },
      );
    await sendQueued({ ids: [id] });
    expect(
      await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({
      status: "FAILED",
      attempts: 2,
      error: "Invalid parameter (code 100)",
    });
    metaResponse = okResponse;
  });

  it("holds everything when Meta refuses the account, and tells the owner", async () => {
    const queued = await queueMessages(
      ["98765 22221", "98765 22222"].map((phone, n) => ({
        schoolId,
        kind: "ABSENT" as const,
        phone,
        dedupeKey: `test:hold:${n}`,
        params: ["Sunrise Public School", `Child ${n}`, "3 Jul 2026"],
      })),
    );
    metaResponse = () =>
      new Response(
        JSON.stringify({
          error: {
            message: "Business eligibility payment issue",
            code: 131042,
          },
        }),
        { status: 400 },
      );
    const held = await sendQueued({ ids: queued });
    expect(held).toMatchObject({ sent: 0, failed: 0, deferred: 2 });
    expect(held.held).toContain("code 131042");
    expect(Sentry.captureMessage).toHaveBeenCalledWith(
      expect.stringContaining("131042"),
      "error",
    );
    for (const id of queued) {
      expect(
        await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id } }),
      ).toMatchObject({
        status: "QUEUED",
        attempts: 0, // a hold doesn't use up a try
        error: "On hold: Business eligibility payment issue (code 131042)",
      });
    }

    // Once the payment is sorted, they go out.
    metaResponse = okResponse;
    expect(await sendQueued({ ids: queued })).toMatchObject({ sent: 2 });
  });

  it("stays within Meta's daily limit; the rest waits", async () => {
    const DAY = 24 * 60 * 60 * 1000;
    // Rahul's parent was messaged today.
    await prisma.whatsAppMessage.updateMany({
      where: { schoolId, dedupeKey: "test:retry" },
      data: { sentAt: new Date(), status: "SENT" },
    });
    const alreadyToday = await prisma.whatsAppMessage.findMany({
      where: {
        status: { in: ["SENDING", "SENT", "DELIVERED", "READ"] },
        createdAt: { gte: new Date(Date.now() - 4 * DAY) },
        OR: [
          { sentAt: { gte: new Date(Date.now() - DAY) } },
          { status: "SENDING" },
        ],
      },
      select: { toPhone: true },
      distinct: ["toPhone"],
    });
    // Room for exactly one new parent today.
    vi.stubEnv("WHATSAPP_DAILY_LIMIT", String(alreadyToday.length + 1));

    const [first, second, again] = await queueMessages(
      [
        ["98765 33331", "a"],
        ["98765 33332", "b"],
        // Rahul's parent was messaged today: costs no new slot.
        ["98765 11111", "c"],
      ].map(([phone, key]) => ({
        schoolId,
        kind: "ABSENT" as const,
        phone,
        dedupeKey: `test:limit:${key}`,
        params: ["Sunrise Public School", "A child", "4 Jul 2026"],
      })),
    );

    const res = await sendQueued({ ids: [first, second, again] });
    expect(res).toMatchObject({ sent: 2, deferred: 1 });
    const status = async (id: string) =>
      (await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id } }))
        .status;
    expect(await status(first)).toBe("SENT");
    expect(await status(again)).toBe("SENT");
    expect(await status(second)).toBe("QUEUED");
    vi.stubEnv("WHATSAPP_DAILY_LIMIT", "");
  });

  describe("the webhook", () => {
    const secret = "test-app-secret";
    const post = (payload: unknown, sign = true) => {
      const body = JSON.stringify(payload);
      const sig = `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;
      return webhookPost(
        new Request("https://www.koraschools.in/api/whatsapp/webhook", {
          method: "POST",
          headers: { "x-hub-signature-256": sign ? sig : "sha256=bad" },
          body,
        }),
      );
    };
    const statusUpdate = (id: string, status: string, extra: object = {}) => ({
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [{ id, status, timestamp: "1780000000", ...extra }],
              },
            },
          ],
        },
      ],
    });
    const reply = (from: string, text: string) => ({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [{ from, type: "text", text: { body: text } }],
              },
            },
          ],
        },
      ],
    });

    beforeEach(() => {
      vi.stubEnv("WHATSAPP_APP_SECRET", secret);
      vi.stubEnv("WHATSAPP_VERIFY_TOKEN", "verify-me");
    });

    it("answers Meta's setup check only with the right token", async () => {
      const ok = await webhookGet(
        new Request(
          "https://x/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42",
        ),
      );
      expect(ok.status).toBe(200);
      expect(await ok.text()).toBe("42");
      const bad = await webhookGet(
        new Request(
          "https://x/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42",
        ),
      );
      expect(bad.status).toBe(403);
    });

    it("refuses unsigned updates", async () => {
      expect((await post({}, false)).status).toBe(401);
      vi.stubEnv("WHATSAPP_APP_SECRET", "");
      expect((await post({})).status).toBe(401);
    });

    it("records delivery, never moving backwards", async () => {
      const msg = await prisma.whatsAppMessage.findFirstOrThrow({
        where: { schoolId, status: "SENT", kind: "FEE_DUE" },
      });
      const wamid = msg.providerId!;
      expect((await post(statusUpdate(wamid, "read"))).status).toBe(200);
      await post(statusUpdate(wamid, "delivered")); // arrives late
      const after = await prisma.whatsAppMessage.findUniqueOrThrow({
        where: { id: msg.id },
      });
      expect(after.status).toBe("READ");
      expect(after.readAt).toEqual(new Date(1780000000 * 1000));

      const other = await prisma.whatsAppMessage.findFirstOrThrow({
        where: { schoolId, status: "SENT", kind: "ABSENT" },
      });
      await post(
        statusUpdate(other.providerId!, "failed", {
          errors: [{ code: 131026, title: "Message undeliverable" }],
        }),
      );
      expect(
        await prisma.whatsAppMessage.findUniqueOrThrow({
          where: { id: other.id },
        }),
      ).toMatchObject({
        status: "FAILED",
        error: "Message undeliverable (code 131026)",
      });
    });

    it("holds a message Meta refuses later for payment; retries an outage", async () => {
      const make = (n: number, attempts = 1) =>
        prisma.whatsAppMessage.create({
          data: {
            schoolId,
            kind: "FEE_RECEIPT",
            toPhone: `9198765333${n}0`,
            template: "kora_fee_receipt",
            params: [
              "Sunrise Public School",
              "100",
              "Child",
              "3 Jul 2026",
              `RCP-${n}`,
            ],
            status: "SENT",
            dedupeKey: `test:late:${n}`,
            providerId: `wamid.late.${n}`,
            attempts,
          },
        });
      const paid = await make(1);
      const outage = await make(2);
      const lastTry = await make(3, 3);
      const fail = (id: string, code: number, title: string) =>
        post(statusUpdate(id, "failed", { errors: [{ code, title }] }));
      const row = (id: string) =>
        prisma.whatsAppMessage.findUniqueOrThrow({ where: { id } });

      // Meta took it, then refused it over payment: it waits, without
      // using up a try, and the owner hears about it.
      await fail("wamid.late.1", 131042, "Business eligibility payment issue");
      expect(await row(paid.id)).toMatchObject({
        status: "QUEUED",
        providerId: null,
        attempts: 0,
        error: "On hold: Business eligibility payment issue (code 131042)",
      });
      expect(Sentry.captureMessage).toHaveBeenCalledWith(
        expect.stringContaining("131042"),
        "error",
      );

      // A passing outage is tried again, until the tries run out.
      await fail("wamid.late.2", 131000, "Something went wrong");
      expect(await row(outage.id)).toMatchObject({
        status: "QUEUED",
        attempts: 1,
        error: "Will try again: Something went wrong (code 131000)",
      });
      await fail("wamid.late.3", 131000, "Something went wrong");
      expect(await row(lastTry.id)).toMatchObject({
        status: "FAILED",
        error: "Something went wrong (code 131000)",
      });
    });

    it("stops messaging a parent who replies STOP, until START", async () => {
      await post(reply("919876543210", " stop "));
      expect(
        await prisma.whatsAppOptOut.count({ where: { phone: "919876543210" } }),
      ).toBe(1);
      expect(metaCalls.map((c) => [c.body.to, c.body.text?.body])).toEqual([
        ["919876543210", REPLIES.stopped],
      ]);
      metaCalls.length = 0;

      const [id] = await queueMessages([
        {
          schoolId,
          studentId: ids.priya,
          kind: "ABSENT",
          phone: "98765 43210",
          dedupeKey: "test:optout",
          params: ["Sunrise Public School", "Priya Sharma", "2 Jul 2026"],
        },
      ]);
      await sendQueued({ ids: [id] });
      expect(metaCalls).toHaveLength(0);
      expect(
        await prisma.whatsAppMessage.findUniqueOrThrow({ where: { id } }),
      ).toMatchObject({
        status: "SKIPPED",
        error: "The parent replied STOP",
      });

      await post(reply("919876543210", "START"));
      expect(
        await prisma.whatsAppOptOut.count({ where: { phone: "919876543210" } }),
      ).toBe(0);
      expect(metaCalls.at(-1)?.body.text?.body).toBe(REPLIES.started);
    });

    it("tells a parent once a day that replies aren't read", async () => {
      // Rahul's parent, who got a message from Sunrise earlier.
      await prisma.school.update({
        where: { id: schoolId },
        data: { phone: "98765 00000" },
      });
      await post(reply("919876511111", "When is the exam?"));
      expect(metaCalls).toHaveLength(1);
      expect(metaCalls[0].body).toMatchObject({
        to: "919876511111",
        type: "text",
        text: {
          body: REPLIES.unread("Sunrise Public School", "+91 98765 00000"),
        },
      });

      await post(reply("919876511111", "Hello?"));
      const react = reply("919876511111", "");
      react.entry[0].changes[0].value.messages[0].type = "reaction";
      await post(react);
      expect(metaCalls).toHaveLength(1);
      expect(
        await prisma.whatsAppOptOut.count({ where: { phone: "919876511111" } }),
      ).toBe(0);
    });
  });

  it("the daily route needs the cron secret", async () => {
    vi.stubEnv("CRON_SECRET", "a-long-cron-secret-value");
    const res = await cronGet(
      new Request("https://x/api/cron/whatsapp", {
        headers: { authorization: "Bearer nope" },
      }),
    );
    expect(res.status).toBe(401);
  });

  describe("settings", () => {
    it("school admins choose the messages", async () => {
      signInAs(ids.admin, "SCHOOL_ADMIN");
      const res = await updateWhatsAppSettings({
        waReceipts: true,
        waDueReminders: false,
        waOverdueReminders: true,
        waAbsenceAlerts: false,
      });
      expect(res).toEqual({ success: true });
      expect(
        await prisma.school.findUniqueOrThrow({
          where: { id: schoolId },
          select: {
            waReceipts: true,
            waDueReminders: true,
            waOverdueReminders: true,
            waAbsenceAlerts: true,
          },
        }),
      ).toEqual({
        waReceipts: true,
        waDueReminders: false,
        waOverdueReminders: true,
        waAbsenceAlerts: false,
      });
    });

    it("refuses teachers, accountants and unknown fields", async () => {
      const all = {
        waReceipts: false,
        waDueReminders: false,
        waOverdueReminders: false,
        waAbsenceAlerts: false,
      };
      signInAs(ids.teacher, "TEACHER");
      expect(await updateWhatsAppSettings(all)).toEqual({
        error: "Unauthorized",
      });
      signInAs(ids.accountant, "ACCOUNTANT");
      expect(await updateWhatsAppSettings(all)).toEqual({
        error: "Unauthorized",
      });
      signInAs(ids.admin, "SCHOOL_ADMIN");
      expect(await updateWhatsAppSettings({ ...all, isActive: false })).toEqual(
        {
          error: "Invalid settings",
        },
      );
    });

    it("the overview shows this school's messages only", async () => {
      const o = await loadWhatsAppOverview(schoolId);
      expect(o.connected).toBe(true);
      expect(o.recent.length).toBeGreaterThan(0);
      expect(o.recent.every((r) => !r.text.includes("Other School"))).toBe(
        true,
      );
      expect(
        o.recent.find((r) => r.kind === "ABSENT" && r.text.includes("Aman")),
      ).toMatchObject({
        status: "SKIPPED",
        error: "Not a valid Indian mobile number",
      });
      expect(o.month.skipped).toBeGreaterThanOrEqual(1);
    });
  });
});
