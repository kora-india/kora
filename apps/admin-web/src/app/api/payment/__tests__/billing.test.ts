import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  vi,
} from "vitest";
import crypto from "crypto";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

import { prisma, purgeSchool } from "@schoolos/db";
import { auth } from "@schoolos/auth";
import { POST as subscribe } from "../subscribe/route";
import { POST as confirm } from "../confirm/route";
import { POST as cancel } from "../cancel/route";
import { POST as webhook } from "../webhook/route";
import { addMonths, autopayStartFor } from "@/lib/billing";

const SECRET = "test-razorpay-secret";
const WEBHOOK_SECRET = "test-webhook-secret";
const run = Math.random().toString(36).slice(2, 8);
const KEY_ID = `rzp_test_billing_${run}`;
const schoolId = `billing-school-${run}`;
let adminId: string;
let newAdminId: string;
let otherNewAdminId: string;

const json = (body: unknown) =>
  new Request("http://localhost/api/payment", {
    method: "POST",
    body: JSON.stringify(body),
  });

const signAs = (id: string, school: string | null) =>
  vi.mocked(auth).mockResolvedValue({
    user: { id, schoolId: school, role: "SCHOOL_ADMIN" },
  } as any);

/** Checkout's signature when a school admin approves a subscription. */
const approval = (
  subscriptionId: string,
  paymentId = `pay_${subscriptionId}`,
) => ({
  razorpay_subscription_id: subscriptionId,
  razorpay_payment_id: paymentId,
  razorpay_signature: crypto
    .createHmac("sha256", SECRET)
    .update(`${paymentId}|${subscriptionId}`)
    .digest("hex"),
});

/** A webhook request as Razorpay signs it. */
const signedEvent = (event: unknown, secret = WEBHOOK_SECRET) => {
  const body = JSON.stringify(event);
  return new Request("http://localhost/api/payment/webhook", {
    method: "POST",
    body,
    headers: {
      "x-razorpay-signature": crypto
        .createHmac("sha256", secret)
        .update(body)
        .digest("hex"),
    },
  });
};

const unix = (date: Date) => Math.floor(date.getTime() / 1000);

/** Razorpay's API, faked: plans, subscriptions and cancellations. */
type Call = { method: string; path: string; body: any };
let calls: Call[] = [];
let made = 0;
const callsTo = (path: string | RegExp) =>
  calls.filter((c) =>
    typeof path === "string" ? c.path === path : path.test(c.path),
  );

function stubRazorpay() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = new URL(url).pathname.replace(/^\/v1/, "");
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method: String(init.method), path, body });
      if (path === "/plans")
        return Response.json({ id: `plan_${run}_${++made}` });
      if (path === "/subscriptions") {
        return Response.json({ id: `sub_${run}_${++made}`, status: "created" });
      }
      if (path.endsWith("/cancel")) {
        return Response.json({ id: path.split("/")[2], status: "cancelled" });
      }
      return Response.json(
        { error: { description: `Unexpected ${path}` } },
        { status: 400 },
      );
    }),
  );
}

const subscription = () =>
  prisma.subscription.findUniqueOrThrow({ where: { schoolId } });

describe("billing periods", () => {
  it("adds calendar months, keeping to the month's last day", () => {
    expect(addMonths(new Date("2026-01-31T10:00:00Z"), 1).toISOString()).toBe(
      "2026-02-28T10:00:00.000Z",
    );
    expect(addMonths(new Date("2026-11-30T10:00:00Z"), 3).toISOString()).toBe(
      "2027-02-28T10:00:00.000Z",
    );
    expect(addMonths(new Date("2026-10-21T10:00:00Z"), 12).toISOString()).toBe(
      "2027-10-21T10:00:00.000Z",
    );
  });

  it("starts a new mandate when the school's trial or paid time runs out", () => {
    const now = new Date("2026-12-25T10:00:00Z");
    const later = new Date("2027-01-10T10:00:00Z");
    expect(
      autopayStartFor({ status: "TRIAL", trialEndsAt: later }, now),
    ).toEqual(later);
    expect(
      autopayStartFor({ status: "ACTIVE", currentPeriodEnd: later }, now),
    ).toEqual(later);
    // Nothing left, or too little for Razorpay to wait: charge at once.
    expect(
      autopayStartFor(
        {
          status: "ACTIVE",
          currentPeriodEnd: new Date("2026-12-20T00:00:00Z"),
        },
        now,
      ),
    ).toBeNull();
    expect(
      autopayStartFor(
        { status: "TRIAL", trialEndsAt: new Date(now.getTime() + 5 * 60_000) },
        now,
      ),
    ).toBeNull();
    expect(autopayStartFor(null, now)).toBeNull();
  });
});

describe("AutoPay", () => {
  const trialEndsAt = new Date(Date.now() + 5 * 86_400_000);

  beforeAll(async () => {
    process.env.RAZORPAY_KEY_SECRET = SECRET;
    process.env.RAZORPAY_KEY_ID = KEY_ID;
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
    // A school on the old 14-day trial, without AutoPay.
    await prisma.school.create({
      data: {
        id: schoolId,
        name: `Billing School ${run}`,
        subdomain: `billing-${run}`,
        plan: "PRO",
        subscription: {
          create: { plan: "PRO", status: "TRIAL", trialEndsAt },
        },
      },
    });
    adminId = (
      await prisma.user.create({
        data: {
          email: `billing-admin-${run}@example.com`,
          password: "x",
          name: "Admin",
          role: "SCHOOL_ADMIN",
          schoolId,
        },
      })
    ).id;
    const newAdmin = (n: string) =>
      prisma.user.create({
        data: {
          email: `billing-${n}-${run}@example.com`,
          password: "x",
          name: "New Admin",
          role: "SCHOOL_ADMIN",
        },
      });
    newAdminId = (await newAdmin("new")).id;
    otherNewAdminId = (await newAdmin("other")).id;
  });

  beforeEach(() => {
    calls = [];
    stubRazorpay();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  afterAll(async () => {
    await prisma.subscriptionOrder.deleteMany({
      where: { userId: { in: [adminId, newAdminId, otherNewAdminId] } },
    });
    await prisma.razorpayPlan.deleteMany({ where: { keyId: KEY_ID } });
    await prisma.user.deleteMany({
      where: { id: { in: [adminId, newAdminId, otherNewAdminId] } },
    });
    await purgeSchool(prisma, schoolId);
  });

  it("opens a new school's checkout to start charging when the 3-month trial ends", async () => {
    signAs(newAdminId, null);
    const res = await subscribe(
      json({
        plan: "BASIC",
        cycle: "YEARLY",
        purpose: "SETUP",
        subdomain: `fresh-${run}`,
      }),
    );
    const body = await res.json();
    expect(res.status).toBe(200);

    expect(body.keyId).toBe(KEY_ID);
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(callsTo("/plans")[0].body).toMatchObject({
      period: "yearly",
      interval: 1,
      item: { amount: 959000, currency: "INR" },
    });
    const created = callsTo("/subscriptions")[0].body;
    const expectedStart = addMonths(new Date(), 3);
    expect(created.plan_id).toBe(`plan_${run}_1`);
    expect(Math.abs(created.start_at - unix(expectedStart))).toBeLessThan(60);
    expect(created.total_count).toBe(10);

    const order = await prisma.subscriptionOrder.findUniqueOrThrow({
      where: { orderId: body.subscriptionId },
    });
    expect(order).toMatchObject({
      plan: "BASIC",
      billingCycle: "YEARLY",
      amount: 959000,
      purpose: "SETUP",
      subdomain: `fresh-${run}`,
      status: "PENDING",
    });
  });

  it("reuses the Razorpay plan for a price, and cancels the unfinished checkout before", async () => {
    signAs(newAdminId, null);
    const first = await prisma.subscriptionOrder.findFirstOrThrow({
      where: { userId: newAdminId, status: "PENDING" },
    });
    const res = await subscribe(
      json({
        plan: "BASIC",
        cycle: "YEARLY",
        purpose: "SETUP",
        subdomain: `fresh-${run}`,
      }),
    );
    expect(res.status).toBe(200);
    expect(callsTo("/plans")).toHaveLength(0);
    expect(callsTo(`/subscriptions/${first.orderId}/cancel`)).toHaveLength(1);
    expect(
      (
        await prisma.subscriptionOrder.findUniqueOrThrow({
          where: { id: first.id },
        })
      ).status,
    ).toBe("CANCELLED");
  });

  it("refuses a plan that's coming soon, and a subdomain someone else holds", async () => {
    signAs(newAdminId, null);
    const soon = await subscribe(
      json({ plan: "ENTERPRISE", purpose: "SETUP", subdomain: `x-${run}` }),
    );
    expect(soon.status).toBe(400);
    expect((await soon.json()).error).toMatch(/coming soon/i);

    signAs(otherNewAdminId, null);
    const taken = await subscribe(
      json({ plan: "PRO", purpose: "SETUP", subdomain: `fresh-${run}` }),
    );
    expect(taken.status).toBe(409);
    expect(callsTo("/subscriptions")).toHaveLength(0);
  });

  it("starts an existing school's AutoPay when its trial ends", async () => {
    signAs(adminId, schoolId);
    const res = await subscribe(
      json({ plan: "PRO", cycle: "MONTHLY", purpose: "AUTOPAY" }),
    );
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.keyId).toBe(KEY_ID);
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(new Date(body.startAt)).toEqual(trialEndsAt);
    expect(callsTo("/subscriptions")[0].body.start_at).toBe(unix(trialEndsAt));
    expect(callsTo("/subscriptions")[0].body.total_count).toBe(120);
  });

  it("puts the approved mandate on the school, keeping its trial", async () => {
    signAs(adminId, schoolId);
    const order = await prisma.subscriptionOrder.findFirstOrThrow({
      where: { schoolId, purpose: "AUTOPAY", status: "PENDING" },
    });
    const res = await confirm(json(approval(order.orderId)));
    expect(res.status).toBe(200);
    expect(await subscription()).toMatchObject({
      plan: "PRO",
      billingCycle: "MONTHLY",
      status: "TRIAL",
      trialEndsAt,
      razorpaySubscriptionId: order.orderId,
      mandateStatus: "authenticated",
    });

    // Confirming again changes nothing.
    const again = await confirm(json(approval(order.orderId)));
    expect(await again.json()).toMatchObject({ alreadyApplied: true });
  });

  it("refuses a tampered approval and someone else's checkout", async () => {
    signAs(adminId, schoolId);
    const order = await prisma.subscriptionOrder.findFirstOrThrow({
      where: { userId: newAdminId, status: "PENDING" },
    });
    const tampered = await confirm(
      json({ ...approval(order.orderId), razorpay_signature: "nope" }),
    );
    expect(tampered.status).toBe(400);
    const notMine = await confirm(json(approval(order.orderId)));
    expect(notMine.status).toBe(400);
  });

  it("switches plan and cycle, cancelling the old mandate", async () => {
    signAs(adminId, schoolId);
    const old = (await subscription()).razorpaySubscriptionId!;
    const res = await subscribe(
      json({ plan: "BASIC", cycle: "YEARLY", purpose: "AUTOPAY" }),
    );
    const { subscriptionId } = await res.json();
    expect((await confirm(json(approval(subscriptionId)))).status).toBe(200);

    expect(callsTo(`/subscriptions/${old}/cancel`)).toHaveLength(1);
    expect(await subscription()).toMatchObject({
      plan: "BASIC",
      billingCycle: "YEARLY",
      status: "TRIAL",
      razorpaySubscriptionId: subscriptionId,
    });
    const school = await prisma.school.findUniqueOrThrow({
      where: { id: schoolId },
    });
    expect(school.plan).toBe("BASIC");
  });

  it("won't set up AutoPay twice for the same plan", async () => {
    signAs(adminId, schoolId);
    const res = await subscribe(
      json({ plan: "BASIC", cycle: "YEARLY", purpose: "AUTOPAY" }),
    );
    expect(res.status).toBe(400);
  });

  it("records each AutoPay charge from the webhook, once", async () => {
    const { razorpaySubscriptionId } = await subscription();
    const start = trialEndsAt;
    const end = addMonths(start, 12);
    const charged = {
      event: "subscription.charged",
      payload: {
        subscription: {
          entity: {
            id: razorpaySubscriptionId,
            status: "active",
            current_start: unix(start),
            current_end: unix(end),
          },
        },
        payment: { entity: { id: `pay_charge_${run}`, amount: 959000 } },
      },
    };
    expect((await webhook(signedEvent(charged))).status).toBe(200);
    expect(await subscription()).toMatchObject({
      status: "ACTIVE",
      trialEndsAt: null,
      currentPeriodStart: new Date(unix(start) * 1000),
      currentPeriodEnd: new Date(unix(end) * 1000),
      paidAmount: 959000,
      mandateStatus: "active",
    });

    // Sent again, or an older charge arriving late: the period stays.
    await webhook(signedEvent(charged));
    const older = structuredClone(charged);
    older.payload.subscription.entity.current_end = unix(start);
    await webhook(signedEvent(older));
    expect((await subscription()).currentPeriodEnd).toEqual(
      new Date(unix(end) * 1000),
    );
  });

  it("records failed charges and cancellations, keeping paid time", async () => {
    const { razorpaySubscriptionId, currentPeriodEnd } = await subscription();
    const event = (name: string, status: string) =>
      signedEvent({
        event: name,
        payload: {
          subscription: { entity: { id: razorpaySubscriptionId, status } },
        },
      });

    await webhook(event("subscription.pending", "pending"));
    expect((await subscription()).mandateStatus).toBe("pending");
    await webhook(event("subscription.halted", "halted"));
    expect((await subscription()).mandateStatus).toBe("halted");
    await webhook(event("subscription.cancelled", "cancelled"));
    expect(await subscription()).toMatchObject({
      mandateStatus: "cancelled",
      status: "ACTIVE",
      currentPeriodEnd,
    });
  });

  it("keeps an ended AutoPay off when an older event arrives late", async () => {
    const before = await subscription();
    expect(before.mandateStatus).toBe("cancelled");
    const id = before.razorpaySubscriptionId!;
    const late = (name: string, status: string, extra: object = {}) =>
      webhook(
        signedEvent({
          event: name,
          payload: { subscription: { entity: { id, status, ...extra } } },
        }),
      );

    for (const [name, status] of [
      ["subscription.authenticated", "authenticated"],
      ["subscription.activated", "active"],
      ["subscription.pending", "pending"],
      ["subscription.updated", "active"],
    ] as const) {
      expect((await late(name, status)).status).toBe(200);
      expect((await subscription()).mandateStatus).toBe("cancelled");
    }

    // A charge taken before it ended still counts as paid time.
    const start = before.currentPeriodEnd!;
    const end = addMonths(start, 12);
    await late("subscription.charged", "active", {
      current_start: unix(start),
      current_end: unix(end),
    });
    expect(await subscription()).toMatchObject({
      status: "ACTIVE",
      currentPeriodEnd: new Date(unix(end) * 1000),
      mandateStatus: "cancelled",
      cancelledAt: before.cancelledAt,
      cancelReason: before.cancelReason,
    });

    // So the school can turn AutoPay on again for the same plan.
    signAs(adminId, schoolId);
    const again = await subscribe(
      json({
        plan: before.plan,
        cycle: before.billingCycle,
        purpose: "AUTOPAY",
      }),
    );
    expect(again.status).toBe(200);
    const { subscriptionId } = await again.json();
    expect((await confirm(json(approval(subscriptionId)))).status).toBe(200);
    expect(await subscription()).toMatchObject({
      razorpaySubscriptionId: subscriptionId,
      mandateStatus: "authenticated",
      cancelledAt: null,
      cancelReason: null,
    });

    // And the old mandate's events no longer reach it.
    await late("subscription.cancelled", "cancelled");
    expect((await subscription()).mandateStatus).toBe("authenticated");
  });

  it("refuses a webhook with a bad signature", async () => {
    const res = await webhook(
      signedEvent({ event: "subscription.charged" }, "someone-else"),
    );
    expect(res.status).toBe(400);
  });

  it("stops a mandate no school uses if it ever charges", async () => {
    const orphan = await prisma.subscriptionOrder.findFirstOrThrow({
      where: { userId: newAdminId, status: "PENDING" },
    });
    const res = await webhook(
      signedEvent({
        event: "subscription.charged",
        payload: {
          subscription: { entity: { id: orphan.orderId, status: "active" } },
        },
      }),
    );
    expect(await res.json()).toMatchObject({ outcome: "orphan-cancelled" });
    expect(callsTo(`/subscriptions/${orphan.orderId}/cancel`)).toHaveLength(1);
  });

  it("charges at once for a school with no time left, and turns AutoPay off on request", async () => {
    await prisma.subscription.update({
      where: { schoolId },
      data: {
        status: "ACTIVE",
        currentPeriodEnd: new Date(Date.now() - 86_400_000),
        mandateStatus: "halted",
      },
    });
    signAs(adminId, schoolId);
    const res = await subscribe(
      json({ plan: "PRO", cycle: "MONTHLY", purpose: "AUTOPAY" }),
    );
    const body = await res.json();
    expect(body.startAt).toBeNull();
    expect(callsTo("/subscriptions")[0].body).not.toHaveProperty("start_at");

    expect((await confirm(json(approval(body.subscriptionId)))).status).toBe(
      200,
    );
    const after = await subscription();
    expect(after).toMatchObject({
      plan: "PRO",
      status: "ACTIVE",
      mandateStatus: "active",
    });
    const days = (after.currentPeriodEnd!.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(27);
    expect(days).toBeLessThan(32);

    const off = await cancel();
    expect(off.status).toBe(200);
    expect(
      callsTo(`/subscriptions/${body.subscriptionId}/cancel`),
    ).toHaveLength(1);
    expect((await subscription()).mandateStatus).toBe("cancelled");
    expect((await cancel()).status).toBe(400);

    // Razorpay's own notice of it doesn't rewrite who turned it off.
    await webhook(
      signedEvent({
        event: "subscription.cancelled",
        payload: {
          subscription: {
            entity: { id: body.subscriptionId, status: "cancelled" },
          },
        },
      }),
    );
    expect((await subscription()).cancelReason).toBe(
      "AutoPay turned off by the school admin",
    );
  });

  it("keeps AutoPay when saving an approval fails once and a charge comes next", async () => {
    const { subscriptionId } = await (
      await subscribe(
        json({ plan: "PRO", cycle: "MONTHLY", purpose: "AUTOPAY" }),
      )
    ).json();
    const { currentPeriodEnd } = await subscription();
    const send = (name: string, status: string, extra: object = {}) =>
      webhook(
        signedEvent({
          event: name,
          payload: {
            subscription: { entity: { id: subscriptionId, status, ...extra } },
            payment: { entity: { id: `pay_next_${run}`, amount: 199_900 } },
          },
        }),
      );

    await prisma.$executeRawUnsafe(
      `CREATE FUNCTION autopay_blip_${run}() RETURNS trigger AS $f$ BEGIN RAISE EXCEPTION 'blip'; END $f$ LANGUAGE plpgsql`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER autopay_blip BEFORE UPDATE ON subscriptions FOR EACH ROW WHEN (OLD."schoolId" = '${schoolId}') EXECUTE FUNCTION autopay_blip_${run}()`,
    );
    try {
      const failed = await send("subscription.authenticated", "authenticated");
      expect(failed.status).toBe(500);
    } finally {
      await prisma.$executeRawUnsafe(
        `DROP FUNCTION autopay_blip_${run}() CASCADE`,
      );
    }

    // Even with no retry in between, the charge applies the approval first.
    const end = addMonths(currentPeriodEnd!, 1);
    calls = [];
    const charged = await send("subscription.charged", "active", {
      current_start: unix(currentPeriodEnd!),
      current_end: unix(end),
    });
    expect(await charged.json()).toMatchObject({ outcome: "applied" });
    expect(callsTo(`/subscriptions/${subscriptionId}/cancel`)).toHaveLength(0);
    expect(await subscription()).toMatchObject({
      razorpaySubscriptionId: subscriptionId,
      mandateStatus: "active",
      currentPeriodEnd: new Date(unix(end) * 1000),
      paidAmount: 199_900,
    });
  });

  describe("moving to a bigger plan in paid time", () => {
    const DAY = 86_400_000;
    /** A year of Basic, paid 100 days ago, on a mandate of its own. */
    const paidBasicYear = async () => {
      const old = `sub_${run}_basic_${++made}`;
      const currentPeriodStart = new Date(Date.now() - 100 * DAY);
      await prisma.subscription.update({
        where: { schoolId },
        data: {
          plan: "BASIC",
          status: "ACTIVE",
          billingCycle: "YEARLY",
          trialEndsAt: null,
          currentPeriodStart,
          currentPeriodEnd: new Date(currentPeriodStart.getTime() + 365 * DAY),
          paidAmount: 959_000,
          razorpaySubscriptionId: old,
          mandateStatus: "active",
        },
      });
      await prisma.school.update({
        where: { id: schoolId },
        data: { plan: "BASIC" },
      });
      signAs(adminId, schoolId);
      return old;
    };
    const buy = (plan: string, cycle: string, extra = {}) =>
      subscribe(json({ plan, cycle, purpose: "AUTOPAY", ...extra }));
    const event = (name: string, id: string, status: string, extra = {}) =>
      signedEvent({
        event: name,
        payload: {
          subscription: { entity: { id, status, ...extra } },
          payment: { entity: { id: `pay_up_${id}`, amount: 1_223_700 } },
        },
      });
    // 265 of 365 days unused: ₹6,962 off ₹19,190.
    const CHARGE = 1_919_000 - 696_200;

    it("charges the price less the unused days, then a full year runs", async () => {
      const old = await paidBasicYear();
      const res = await buy("PRO", "YEARLY", { expectedCharge: CHARGE });
      const body = await res.json();
      expect(res.status).toBe(200);
      expect(body.upfrontAmount).toBe(CHARGE);

      const created = callsTo("/subscriptions")[0].body;
      const yearOn = addMonths(new Date(), 12);
      expect(created.addons).toEqual([
        {
          item: { name: "Switch to Kora Pro", amount: CHARGE, currency: "INR" },
        },
      ]);
      expect(Math.abs(created.start_at - unix(yearOn))).toBeLessThan(60);
      // The upfront charge is the first of the ten.
      expect(created.total_count).toBe(9);
      // Nothing changes until it is paid.
      expect((await subscription()).plan).toBe("BASIC");

      expect((await confirm(json(approval(body.subscriptionId)))).status).toBe(
        200,
      );
      const after = await subscription();
      expect(after).toMatchObject({
        plan: "PRO",
        billingCycle: "YEARLY",
        status: "ACTIVE",
        paidAmount: 1_919_000,
        mandateStatus: "authenticated",
        razorpaySubscriptionId: body.subscriptionId,
      });
      expect(
        Math.abs(after.currentPeriodEnd!.getTime() - yearOn.getTime()),
      ).toBeLessThan(60_000);
      expect(callsTo(`/subscriptions/${old}/cancel`)).toHaveLength(1);
      expect(
        (
          await prisma.activityLog.findFirstOrThrow({
            where: { schoolId, action: "subscription.autopay" },
            orderBy: { createdAt: "desc" },
          })
        ).summary,
      ).toBe(
        "Switched to the PRO plan, yearly: paid ₹12,228 after ₹6,962 off for unused time",
      );

      // If Razorpay also reports the payment as a charge, even twice, the
      // period stays as it is.
      await webhook(
        event("subscription.charged", body.subscriptionId, "authenticated"),
      );
      await webhook(
        event("subscription.charged", body.subscriptionId, "authenticated"),
      );
      expect((await subscription()).currentPeriodEnd).toEqual(
        after.currentPeriodEnd,
      );
    });

    it("refuses Pro monthly during the paid year, without calling Razorpay", async () => {
      await paidBasicYear();
      const res = await buy("PRO", "MONTHLY");
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(
        /paid for until .* Choose Pro yearly/,
      );
      // Changing Basic to monthly first doesn't open it either.
      const basic = await (await buy("BASIC", "MONTHLY")).json();
      await confirm(json(approval(basic.subscriptionId)));
      expect((await subscription()).billingCycle).toBe("MONTHLY");
      calls = [];
      expect((await buy("PRO", "MONTHLY")).status).toBe(409);
      expect(calls).toHaveLength(0);
    });

    it("stops if the amount shown is out of date, or what was paid isn't known", async () => {
      await paidBasicYear();
      const stale = await buy("PRO", "YEARLY", { expectedCharge: 960_000 });
      expect(stale.status).toBe(409);
      expect((await stale.json()).code).toBe("AMOUNT_CHANGED");

      await prisma.subscription.update({
        where: { schoolId },
        data: { paidAmount: null },
      });
      const unknown = await buy("PRO", "YEARLY");
      expect(unknown.status).toBe(409);
      expect((await unknown.json()).error).toMatch(/contact support/);
      expect(calls).toHaveLength(0);
    });

    it("applies the payment on Razorpay's next try if saving it fails once", async () => {
      await paidBasicYear();
      const { subscriptionId } = await (await buy("PRO", "YEARLY")).json();
      const approved = () =>
        webhook(
          event("subscription.authenticated", subscriptionId, "authenticated"),
        );

      await prisma.$executeRawUnsafe(
        `CREATE FUNCTION billing_blip_${run}() RETURNS trigger AS $f$ BEGIN RAISE EXCEPTION 'blip'; END $f$ LANGUAGE plpgsql`,
      );
      await prisma.$executeRawUnsafe(
        `CREATE TRIGGER billing_blip BEFORE UPDATE ON subscriptions FOR EACH ROW WHEN (OLD."schoolId" = '${schoolId}') EXECUTE FUNCTION billing_blip_${run}()`,
      );
      try {
        expect((await approved()).status).toBe(500);
      } finally {
        await prisma.$executeRawUnsafe(
          `DROP FUNCTION billing_blip_${run}() CASCADE`,
        );
      }
      expect((await subscription()).plan).toBe("BASIC");

      expect((await approved()).status).toBe(200);
      expect(await subscription()).toMatchObject({
        plan: "PRO",
        paidAmount: 1_919_000,
        razorpaySubscriptionId: subscriptionId,
      });
      // The page confirming afterwards is told it's done.
      expect(
        await (await confirm(json(approval(subscriptionId)))).json(),
      ).toMatchObject({ success: true, alreadyApplied: true });
    });

    it("cancels an upgrade paid after its checkout was replaced", async () => {
      await paidBasicYear();
      const first = await (await buy("PRO", "YEARLY")).json();
      await buy("PRO", "YEARLY");
      calls = [];
      const res = await webhook(
        event(
          "subscription.authenticated",
          first.subscriptionId,
          "authenticated",
        ),
      );
      expect(await res.json()).toMatchObject({ outcome: "orphan-cancelled" });
      expect(
        callsTo(`/subscriptions/${first.subscriptionId}/cancel`),
      ).toHaveLength(1);
      expect((await subscription()).plan).toBe("BASIC");
    });

    it("records what each renewal cost", async () => {
      const id = await paidBasicYear();
      const { currentPeriodEnd } = await subscription();
      await webhook(
        event("subscription.charged", id, "active", {
          current_start: unix(currentPeriodEnd!),
          current_end: unix(addMonths(currentPeriodEnd!, 12)),
        }),
      );
      // No order for this made-up mandate, so the payment itself is used.
      expect((await subscription()).paidAmount).toBe(1_223_700);
    });
  });
});
