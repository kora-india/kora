import { prisma } from "@schoolos/db";
import { createLogger } from "@schoolos/logger";
import { resolveTimeZone, todayInTimeZone } from "@/lib/fees/timezone";
import { whatsappConfig } from "./client";
import {
  queueMessages,
  sendQueued,
  sendSoon,
  type OutgoingMessage,
} from "./outbox";
import { formatMessageDate, formatRupees } from "./templates";

const logger = createLogger("whatsapp-notify");

const DAY = 24 * 60 * 60 * 1000;
/** Fee due reminders go this many days before the due date. */
export const DUE_REMINDER_DAYS_BEFORE = 3;
/** Overdue reminders go this many days after the due date. */
export const OVERDUE_REMINDER_DAYS_AFTER = [3, 10];

const addDays = (date: Date, days: number) =>
  new Date(date.getTime() + days * DAY);
const isoDate = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Queues the receipt for a payment just recorded, if the school has
 * receipts switched on, and sends it after the response. Never throws: a
 * payment must not fail because of WhatsApp.
 */
export async function notifyPaymentReceipt(
  schoolId: string,
  paymentId: string,
) {
  try {
    if (!whatsappConfig()) return;
    const payment = await prisma.paymentTransaction.findFirst({
      where: { id: paymentId, schoolId, status: "SUCCESS", importId: null },
      select: {
        id: true,
        amount: true,
        date: true,
        receiptNo: true,
        studentId: true,
        student: { select: { name: true, parentPhone: true } },
        school: {
          select: {
            name: true,
            timezone: true,
            waReceipts: true,
            isActive: true,
          },
        },
      },
    });
    if (!payment?.school.waReceipts || !payment.school.isActive) return;
    const ids = await queueMessages([
      {
        schoolId,
        studentId: payment.studentId,
        kind: "FEE_RECEIPT",
        phone: payment.student.parentPhone,
        dedupeKey: `receipt:${payment.id}`,
        // kora_payment_receipt: amount, student, school, date, receipt no.
        params: [
          formatRupees(Number(payment.amount)),
          payment.student.name,
          payment.school.name,
          formatMessageDate(
            payment.date,
            resolveTimeZone(payment.school.timezone),
          ),
          payment.receiptNo,
        ],
      },
    ]);
    sendSoon(ids);
  } catch (e) {
    logger.error(
      { err: e, schoolId, paymentId },
      "Couldn't queue the WhatsApp receipt",
    );
  }
}

/** What's still owed on the given bills, per student and due date. */
async function unpaidByStudentAndDate(
  schoolId: string,
  statuses: ("PENDING" | "PARTIAL" | "OVERDUE")[],
  dueDates: Date[],
) {
  const charges = await prisma.feeCharge.findMany({
    where: {
      schoolId,
      status: { in: statuses },
      dueDate: { in: dueDates },
      student: { isActive: true },
    },
    select: {
      studentId: true,
      dueDate: true,
      student: { select: { name: true, parentPhone: true } },
      items: {
        where: { status: { not: "WAIVED" } },
        select: { amount: true, paidAmount: true },
      },
    },
  });
  const owed = new Map<
    string,
    {
      studentId: string;
      dueDate: Date;
      name: string;
      phone: string;
      amount: number;
    }
  >();
  for (const c of charges) {
    const unpaid = c.items.reduce(
      (sum, i) => sum + Math.max(0, Number(i.amount) - Number(i.paidAmount)),
      0,
    );
    if (unpaid <= 0) continue;
    const key = `${c.studentId}:${isoDate(c.dueDate)}`;
    const prev = owed.get(key);
    owed.set(key, {
      studentId: c.studentId,
      dueDate: c.dueDate,
      name: c.student.name,
      phone: c.student.parentPhone,
      amount: Math.round(((prev?.amount ?? 0) + unpaid) * 100) / 100,
    });
  }
  return [...owed.values()];
}

/** The messages one school should get today, by the school's own calendar. */
export async function dailyMessagesForSchool(
  school: {
    id: string;
    name: string;
    timezone: string | null;
    waDueReminders: boolean;
    waOverdueReminders: boolean;
    waAbsenceAlerts: boolean;
  },
  now = new Date(),
): Promise<OutgoingMessage[]> {
  const today = todayInTimeZone(school.timezone, now);
  const messages: OutgoingMessage[] = [];
  // Bill due dates are calendar dates (UTC midnight), so they print in UTC.
  const dateParam = (d: Date) => formatMessageDate(d, "UTC");

  if (school.waDueReminders) {
    const dueOn = addDays(today, DUE_REMINDER_DAYS_BEFORE);
    for (const o of await unpaidByStudentAndDate(
      school.id,
      ["PENDING", "PARTIAL"],
      [dueOn],
    )) {
      messages.push({
        schoolId: school.id,
        studentId: o.studentId,
        kind: "FEE_DUE",
        phone: o.phone,
        dedupeKey: `due:${o.studentId}:${isoDate(o.dueDate)}`,
        params: [
          school.name,
          formatRupees(o.amount),
          o.name,
          dateParam(o.dueDate),
        ],
      });
    }
  }

  if (school.waOverdueReminders) {
    const dueDates = OVERDUE_REMINDER_DAYS_AFTER.map((d) => addDays(today, -d));
    // The late-fee job marks bills OVERDUE overnight; one it hasn't reached
    // yet still counts.
    for (const o of await unpaidByStudentAndDate(
      school.id,
      ["PENDING", "PARTIAL", "OVERDUE"],
      dueDates,
    )) {
      const daysLate = Math.round(
        (today.getTime() - o.dueDate.getTime()) / DAY,
      );
      messages.push({
        schoolId: school.id,
        studentId: o.studentId,
        kind: "FEE_OVERDUE",
        phone: o.phone,
        dedupeKey: `overdue:${o.studentId}:${isoDate(o.dueDate)}:${daysLate}`,
        params: [
          school.name,
          formatRupees(o.amount),
          o.name,
          dateParam(o.dueDate),
        ],
      });
    }
  }

  if (school.waAbsenceAlerts) {
    const absences = await prisma.attendance.findMany({
      where: {
        schoolId: school.id,
        date: today,
        status: "ABSENT",
        student: { isActive: true },
      },
      select: {
        studentId: true,
        student: { select: { name: true, parentPhone: true } },
      },
    });
    for (const a of absences) {
      messages.push({
        schoolId: school.id,
        studentId: a.studentId,
        kind: "ABSENT",
        phone: a.student.parentPhone,
        dedupeKey: `absent:${a.studentId}:${isoDate(today)}`,
        params: [school.name, a.student.name, dateParam(today)],
      });
    }
  }
  return messages;
}

/**
 * The daily run: queues today's reminders and absence alerts for every
 * active school that switched them on, then sends everything still queued
 * (including receipts whose quick send didn't happen).
 */
export async function runDailyWhatsApp(now = new Date()) {
  if (!whatsappConfig()) {
    return { queued: 0, sent: 0, failed: 0, skipped: 0, deferred: 0 };
  }

  // A send that died between claiming and finishing is left as SENDING.
  // After an hour, call it failed rather than risk sending it twice.
  await prisma.whatsAppMessage.updateMany({
    where: {
      status: "SENDING",
      updatedAt: { lt: new Date(now.getTime() - 60 * 60 * 1000) },
    },
    data: { status: "FAILED", error: "Sending was interrupted; not retried" },
  });

  // A receipt or reminder that has waited 3 days (over the daily limit, or
  // on hold for a payment problem) is out of date; don't send it late.
  await prisma.whatsAppMessage.updateMany({
    where: {
      status: "QUEUED",
      createdAt: { lt: new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000) },
    },
    data: { status: "FAILED", error: "Not sent within 3 days; too late now" },
  });

  const schools = await prisma.school.findMany({
    where: {
      isActive: true,
      OR: [
        { waDueReminders: true },
        { waOverdueReminders: true },
        { waAbsenceAlerts: true },
      ],
    },
    select: {
      id: true,
      name: true,
      timezone: true,
      waDueReminders: true,
      waOverdueReminders: true,
      waAbsenceAlerts: true,
    },
  });

  let queued = 0;
  for (const school of schools) {
    try {
      const ids = await queueMessages(
        await dailyMessagesForSchool(school, now),
      );
      queued += ids.length;
    } catch (e) {
      logger.error(
        { err: e, schoolId: school.id },
        "Couldn't queue a school's WhatsApp messages",
      );
    }
  }
  const sent = await sendQueued({ limit: 2000, budgetMs: 50_000 });
  return { queued, ...sent };
}
