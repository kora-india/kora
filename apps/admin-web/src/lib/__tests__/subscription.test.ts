import { describe, it, expect } from "vitest";
import {
  evaluateSubscriptionValidity,
  hasFeatureAccess,
  GRACE_PERIOD_DAYS,
  TRIAL_MONTHS,
} from "../subscription";
import { SubscriptionPlan, SubscriptionStatus } from "@schoolos/db";
import { DEFAULT_PLANS, type PlanCatalog } from "@/lib/plans";

describe("Subscription Validity & Trial Engine", () => {
  const baseDate = new Date("2026-09-01T12:00:00Z");

  it("should evaluate an active trial with remaining days", () => {
    const trialEndsAt = new Date("2026-09-11T12:00:00Z"); // 10 days later
    const result = evaluateSubscriptionValidity(
      {
        plan: SubscriptionPlan.PRO,
        status: SubscriptionStatus.TRIAL,
        trialEndsAt,
      },
      baseDate,
    );

    expect(result.isTrial).toBe(true);
    expect(result.isActive).toBe(true);
    expect(result.isExpired).toBe(false);
    expect(result.daysRemaining).toBe(10);
    expect(result.status).toBe(SubscriptionStatus.TRIAL);
  });

  it("should evaluate an expired trial when trialEndsAt has passed", () => {
    const trialEndsAt = new Date("2026-08-31T12:00:00Z"); // 1 day before baseDate
    const result = evaluateSubscriptionValidity(
      {
        plan: SubscriptionPlan.PRO,
        status: SubscriptionStatus.TRIAL,
        trialEndsAt,
      },
      baseDate,
    );

    expect(result.isTrial).toBe(true);
    expect(result.isActive).toBe(false);
    expect(result.isExpired).toBe(true);
    expect(result.daysRemaining).toBe(0);
    expect(result.status).toBe(SubscriptionStatus.EXPIRED);
  });

  it("keeps a school working while AutoPay collects the first charge", () => {
    // Trial ended 2 days ago; the mandate is approved and charging.
    const trialEndsAt = new Date("2026-08-30T12:00:00Z");
    for (const mandateStatus of ["authenticated", "active", "pending"]) {
      const result = evaluateSubscriptionValidity(
        {
          plan: SubscriptionPlan.PRO,
          status: SubscriptionStatus.TRIAL,
          trialEndsAt,
          mandateStatus,
        },
        baseDate,
      );
      expect(result.status).toBe(SubscriptionStatus.PAST_DUE);
      expect(result.isActive).toBe(true);
      expect(result.isExpired).toBe(false);
      expect(result.daysRemaining).toBe(GRACE_PERIOD_DAYS - 2);
    }
  });

  it("ends the trial when AutoPay is off, or the grace period is over", () => {
    const off = evaluateSubscriptionValidity(
      {
        plan: SubscriptionPlan.PRO,
        status: SubscriptionStatus.TRIAL,
        trialEndsAt: new Date("2026-08-31T12:00:00Z"),
        mandateStatus: "cancelled",
      },
      baseDate,
    );
    expect(off.isExpired).toBe(true);

    const late = evaluateSubscriptionValidity(
      {
        plan: SubscriptionPlan.PRO,
        status: SubscriptionStatus.TRIAL,
        trialEndsAt: new Date("2026-08-20T12:00:00Z"),
        mandateStatus: "pending",
      },
      baseDate,
    );
    expect(late.isExpired).toBe(true);
  });

  it("counts a whole trial when no end date was saved", () => {
    const result = evaluateSubscriptionValidity(
      { plan: SubscriptionPlan.BASIC, status: SubscriptionStatus.TRIAL },
      baseDate,
    );
    expect(result.isTrial).toBe(true);
    expect(result.daysRemaining).toBe(TRIAL_MONTHS * 30);
  });

  it("should evaluate an active paid subscription within billing cycle", () => {
    const currentPeriodEnd = new Date("2026-09-25T12:00:00Z"); // 24 days later
    const result = evaluateSubscriptionValidity(
      {
        plan: SubscriptionPlan.PRO,
        status: SubscriptionStatus.ACTIVE,
        currentPeriodEnd,
      },
      baseDate,
    );

    expect(result.isTrial).toBe(false);
    expect(result.isActive).toBe(true);
    expect(result.isPastDue).toBe(false);
    expect(result.isExpired).toBe(false);
    expect(result.daysRemaining).toBe(24);
  });

  it("should grant 7-day grace period (PAST_DUE) when period ends recently", () => {
    // 3 days past currentPeriodEnd
    const currentPeriodEnd = new Date("2026-08-29T12:00:00Z");
    const result = evaluateSubscriptionValidity(
      {
        plan: SubscriptionPlan.BASIC,
        status: SubscriptionStatus.ACTIVE,
        currentPeriodEnd,
      },
      baseDate,
    );

    expect(result.isPastDue).toBe(true);
    expect(result.isActive).toBe(true); // Still permitted write operations during grace
    expect(result.isExpired).toBe(false);
    expect(result.daysRemaining).toBe(4); // 7 - 3 = 4 days grace remaining
    expect(result.status).toBe(SubscriptionStatus.PAST_DUE);
  });

  it("should mark subscription EXPIRED when period ended more than 7 days ago", () => {
    // 10 days past currentPeriodEnd
    const currentPeriodEnd = new Date("2026-08-22T12:00:00Z");
    const result = evaluateSubscriptionValidity(
      {
        plan: SubscriptionPlan.BASIC,
        status: SubscriptionStatus.ACTIVE,
        currentPeriodEnd,
      },
      baseDate,
    );

    expect(result.isExpired).toBe(true);
    expect(result.isActive).toBe(false);
    expect(result.status).toBe(SubscriptionStatus.EXPIRED);
    expect(result.daysRemaining).toBe(0);
  });

  it("should treat CANCELLED subscription as expired", () => {
    const result = evaluateSubscriptionValidity(
      {
        plan: SubscriptionPlan.PRO,
        status: SubscriptionStatus.CANCELLED,
      },
      baseDate,
    );

    expect(result.isExpired).toBe(true);
    expect(result.isActive).toBe(false);
    expect(result.status).toBe(SubscriptionStatus.CANCELLED);
  });
});

describe("Feature Gating Matrix", () => {
  it("opens only the chosen plan's modules during a TRIAL", () => {
    const trial = SubscriptionStatus.TRIAL;
    expect(
      hasFeatureAccess(
        SubscriptionPlan.BASIC,
        trial,
        "TRANSPORT",
        DEFAULT_PLANS,
      ),
    ).toBe(true);
    expect(
      hasFeatureAccess(SubscriptionPlan.BASIC, trial, "EXAMS", DEFAULT_PLANS),
    ).toBe(false);
    expect(
      hasFeatureAccess(SubscriptionPlan.PRO, trial, "ANALYTICS", DEFAULT_PLANS),
    ).toBe(true);
  });

  it("should allow TRANSPORT on BASIC tier, but restrict EXAMS, TIMETABLE, and ANALYTICS", () => {
    expect(
      hasFeatureAccess(
        SubscriptionPlan.BASIC,
        SubscriptionStatus.ACTIVE,
        "TRANSPORT",
        DEFAULT_PLANS,
      ),
    ).toBe(true);
    expect(
      hasFeatureAccess(
        SubscriptionPlan.BASIC,
        SubscriptionStatus.ACTIVE,
        "EXAMS",
        DEFAULT_PLANS,
      ),
    ).toBe(false);
    expect(
      hasFeatureAccess(
        SubscriptionPlan.BASIC,
        SubscriptionStatus.ACTIVE,
        "TIMETABLE",
        DEFAULT_PLANS,
      ),
    ).toBe(false);
    expect(
      hasFeatureAccess(
        SubscriptionPlan.BASIC,
        SubscriptionStatus.ACTIVE,
        "ANALYTICS",
        DEFAULT_PLANS,
      ),
    ).toBe(false);
  });

  it("should allow all features on PRO and ENTERPRISE tiers", () => {
    for (const plan of [SubscriptionPlan.PRO, SubscriptionPlan.ENTERPRISE]) {
      expect(
        hasFeatureAccess(
          plan,
          SubscriptionStatus.ACTIVE,
          "EXAMS",
          DEFAULT_PLANS,
        ),
      ).toBe(true);
      expect(
        hasFeatureAccess(
          plan,
          SubscriptionStatus.ACTIVE,
          "TIMETABLE",
          DEFAULT_PLANS,
        ),
      ).toBe(true);
      expect(
        hasFeatureAccess(
          plan,
          SubscriptionStatus.ACTIVE,
          "ANALYTICS",
          DEFAULT_PLANS,
        ),
      ).toBe(true);
      expect(
        hasFeatureAccess(
          plan,
          SubscriptionStatus.ACTIVE,
          "TRANSPORT",
          DEFAULT_PLANS,
        ),
      ).toBe(true);
    }
  });

  it("follows the modules the super admin gave each plan", () => {
    const edited: PlanCatalog = {
      ...DEFAULT_PLANS,
      BASIC: { ...DEFAULT_PLANS.BASIC, modules: ["TRANSPORT", "EXAMS"] },
      PRO: { ...DEFAULT_PLANS.PRO, modules: ["TRANSPORT"] },
    };
    const active = SubscriptionStatus.ACTIVE;
    expect(
      hasFeatureAccess(SubscriptionPlan.BASIC, active, "EXAMS", edited),
    ).toBe(true);
    expect(
      hasFeatureAccess(SubscriptionPlan.PRO, active, "ANALYTICS", edited),
    ).toBe(false);
    // A trial opens only its own plan's modules.
    expect(
      hasFeatureAccess(
        SubscriptionPlan.PRO,
        SubscriptionStatus.TRIAL,
        "ANALYTICS",
        edited,
      ),
    ).toBe(false);
    expect(
      hasFeatureAccess(
        SubscriptionPlan.BASIC,
        SubscriptionStatus.TRIAL,
        "EXAMS",
        edited,
      ),
    ).toBe(true);
  });

  it("D16: honours a stored EXPIRED status even without a period end", () => {
    const result = evaluateSubscriptionValidity(
      { plan: SubscriptionPlan.PRO, status: SubscriptionStatus.EXPIRED },
      new Date("2026-09-01T12:00:00Z"),
    );
    expect(result.status).toBe(SubscriptionStatus.EXPIRED);
    expect(result.isActive).toBe(false);
    expect(result.isExpired).toBe(true);
  });

  it("D16: reports PAST_DUE without a period end as past due, not active", () => {
    const result = evaluateSubscriptionValidity(
      { plan: SubscriptionPlan.BASIC, status: SubscriptionStatus.PAST_DUE },
      new Date("2026-09-01T12:00:00Z"),
    );
    expect(result.status).toBe(SubscriptionStatus.PAST_DUE);
    expect(result.isPastDue).toBe(true);
    expect(result.isActive).toBe(true);
  });
});
