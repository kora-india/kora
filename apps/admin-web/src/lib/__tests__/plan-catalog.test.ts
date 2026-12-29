import { describe, it, expect } from "vitest";
import { buildPlanCatalog, type PlanConfigRow } from "../plan-catalog";
import {
  applyPlanInput,
  parsePlanInput,
  planToInput,
  planToRow,
  type PlanInput,
} from "../plan-input";
import {
  DEFAULT_PLANS,
  cheapestPlanWith,
  paidPlansByPrice,
  type PlanCatalog,
} from "../plans";
import { recommendedPlan } from "@/components/setup/setup-model";

const row = (overrides: Partial<PlanConfigRow> = {}): PlanConfigRow => ({
  plan: "BASIC",
  name: "Starter",
  tagline: "For small schools.",
  monthlyPriceInr: 799,
  yearlyPriceInr: 7990,
  maxStudents: 300,
  maxTeachers: 15,
  maxClasses: null,
  modules: ["TRANSPORT"],
  benefits: ["Up to 300 students"],
  popular: false,
  comingSoon: false,
  ...overrides,
});

const input = (overrides: Partial<PlanInput> = {}): PlanInput => ({
  ...planToInput(DEFAULT_PLANS.BASIC),
  ...overrides,
});

describe("buildPlanCatalog", () => {
  it("uses the defaults until a plan is saved", () => {
    expect(buildPlanCatalog([])).toEqual(DEFAULT_PLANS);
  });

  it("replaces a saved plan; null limits are unlimited", () => {
    const plans = buildPlanCatalog([row()]);
    expect(plans.BASIC).toEqual({
      id: "BASIC",
      name: "Starter",
      tagline: "For small schools.",
      monthlyPriceInr: 799,
      yearlyPriceInr: 7990,
      limits: { maxStudents: 300, maxTeachers: 15, maxClasses: Infinity },
      modules: ["TRANSPORT"],
      features: ["Up to 300 students"],
      popular: false,
      comingSoon: false,
    });
    expect(plans.PRO).toEqual(DEFAULT_PLANS.PRO);
  });

  it("prices a year at 20% off twelve months until one is saved", () => {
    const plans = buildPlanCatalog([row({ yearlyPriceInr: null })]);
    expect(plans.BASIC.yearlyPriceInr).toBe(7670);
  });

  it("has no Free plan, and Enterprise is coming soon by default", () => {
    const plans = buildPlanCatalog([row({ plan: "FREE" })]);
    expect(Object.keys(plans)).toEqual(["BASIC", "PRO", "ENTERPRISE"]);
    expect(plans.ENTERPRISE.comingSoon).toBe(true);
    expect(plans.BASIC.comingSoon).toBeFalsy();
  });

  it("drops modules and plans it doesn't know", () => {
    const plans = buildPlanCatalog([
      row({ modules: ["EXAMS", "LIBRARY"] }),
      row({ plan: "PLATINUM" }),
    ]);
    expect(plans.BASIC.modules).toEqual(["EXAMS"]);
    expect(Object.keys(plans)).toEqual(["BASIC", "PRO", "ENTERPRISE"]);
  });

  it("still applies old plan_limits rows to plans never saved", () => {
    const plans = buildPlanCatalog(
      [row()],
      [
        { plan: "PRO", maxStudents: 2500, maxTeachers: 120, maxClasses: 70 },
        { plan: "BASIC", maxStudents: 1, maxTeachers: 1, maxClasses: 1 },
      ],
    );
    expect(plans.PRO.limits).toEqual({
      maxStudents: 2500,
      maxTeachers: 120,
      maxClasses: 70,
    });
    // The saved row wins over the old limits.
    expect(plans.BASIC.limits.maxStudents).toBe(300);
  });

  it("doesn't change the defaults it starts from", () => {
    buildPlanCatalog(
      [],
      [{ plan: "BASIC", maxStudents: 1, maxTeachers: 1, maxClasses: 1 }],
    );
    expect(DEFAULT_PLANS.BASIC.limits.maxStudents).toBe(500);
  });
});

describe("parsePlanInput", () => {
  it("accepts a valid plan and trims its text", () => {
    const result = parsePlanInput(
      "BASIC",
      input({ name: "  Starter ", features: [" Fees ", "Notices"] }),
    );
    expect(result).toMatchObject({
      data: { name: "Starter", features: ["Fees", "Notices"] },
    });
  });

  it("keeps modules in catalogue order without repeats", () => {
    const result = parsePlanInput(
      "PRO",
      input({ modules: ["ANALYTICS", "TRANSPORT", "ANALYTICS"] }),
    );
    expect("data" in result && result.data.modules).toEqual([
      "TRANSPORT",
      "ANALYTICS",
    ]);
  });

  it("reports each bad field under its own name", () => {
    const result = parsePlanInput(
      "BASIC",
      input({ name: "", maxStudents: NaN, features: ["Fees", "  "] }),
    );
    expect(result).toMatchObject({
      fieldErrors: {
        name: "Name is required",
        maxStudents: "Enter a number",
        "features.1": "Benefit can't be empty",
      },
    });
  });

  it("needs at least one benefit", () => {
    expect(parsePlanInput("BASIC", input({ features: [] }))).toMatchObject({
      fieldErrors: { features: "Add at least one benefit" },
    });
  });

  it("charges at least ₹1 a month and a year", () => {
    expect(parsePlanInput("PRO", input({ monthlyPriceInr: 0 }))).toMatchObject({
      fieldErrors: { monthlyPriceInr: "A plan costs at least ₹1" },
    });
    expect(parsePlanInput("PRO", input({ yearlyPriceInr: 0 }))).toMatchObject({
      fieldErrors: { yearlyPriceInr: "A plan costs at least ₹1" },
    });
  });

  it("never makes a coming-soon plan most popular", () => {
    expect(
      parsePlanInput("ENTERPRISE", input({ comingSoon: true, popular: true })),
    ).toMatchObject({ fieldErrors: { popular: expect.any(String) } });
  });
});

describe("applyPlanInput", () => {
  const parse = (overrides: Partial<PlanInput>) => {
    const result = parsePlanInput("BASIC", input(overrides));
    if (!("data" in result)) throw new Error(result.error);
    return result.data;
  };

  it("leaves one plan most popular", () => {
    const plans = applyPlanInput(
      DEFAULT_PLANS,
      "BASIC",
      parse({ popular: true }),
    );
    expect(plans.BASIC.popular).toBe(true);
    expect(plans.PRO.popular).toBe(false);
    expect(DEFAULT_PLANS.PRO.popular).toBe(true);
  });

  it("stores unlimited as null and reads it back as Infinity", () => {
    const plans = applyPlanInput(
      DEFAULT_PLANS,
      "BASIC",
      parse({ maxClasses: null }),
    );
    expect(plans.BASIC.limits.maxClasses).toBe(Infinity);
    expect(planToRow(plans.BASIC).maxClasses).toBeNull();
    expect(planToInput(plans.BASIC).maxClasses).toBeNull();
  });

  it("saves the yearly price and the coming-soon switch", () => {
    const plans = applyPlanInput(
      DEFAULT_PLANS,
      "BASIC",
      parse({ yearlyPriceInr: 9000, comingSoon: true }),
    );
    expect(planToRow(plans.BASIC)).toMatchObject({
      yearlyPriceInr: 9000,
      comingSoon: true,
    });
  });
});

describe("plans by price", () => {
  // Basic repriced above Pro, with exams moved down to it.
  const repriced: PlanCatalog = {
    ...DEFAULT_PLANS,
    BASIC: {
      ...DEFAULT_PLANS.BASIC,
      monthlyPriceInr: 2499,
      modules: ["TRANSPORT", "EXAMS"],
    },
    PRO: { ...DEFAULT_PLANS.PRO, modules: ["TRANSPORT"] },
  };

  it("lists paid plans cheapest first", () => {
    expect(paidPlansByPrice(repriced).map((p) => p.id)).toEqual([
      "PRO",
      "BASIC",
      "ENTERPRISE",
    ]);
  });

  it("never names a coming-soon plan to upgrade to", () => {
    // Only Enterprise, still coming soon, has analytics.
    const onlyEnterprise: PlanCatalog = {
      ...DEFAULT_PLANS,
      PRO: { ...DEFAULT_PLANS.PRO, modules: [] },
    };
    expect(cheapestPlanWith(onlyEnterprise, "ANALYTICS")).toBeNull();
  });

  it("names the cheapest plan that unlocks a module", () => {
    expect(cheapestPlanWith(DEFAULT_PLANS, "TRANSPORT")?.id).toBe("BASIC");
    expect(cheapestPlanWith(repriced, "EXAMS")?.id).toBe("BASIC");
    expect(cheapestPlanWith(repriced, "TRANSPORT")?.id).toBe("PRO");
  });

  it("has no plan to offer when none unlocks the module", () => {
    const none: PlanCatalog = {
      ...DEFAULT_PLANS,
      PRO: { ...DEFAULT_PLANS.PRO, modules: [] },
      ENTERPRISE: { ...DEFAULT_PLANS.ENTERPRISE, modules: [] },
    };
    expect(cheapestPlanWith(none, "ANALYTICS")).toBeNull();
  });

  it("recommends the cheapest open plan with room at setup", () => {
    // Pro (now cheapest) holds 2,000 students.
    expect(recommendedPlan(repriced, 400)).toBe("PRO");
    // Enterprise is coming soon, so the biggest open plan.
    expect(recommendedPlan(repriced, 5000)).toBe("PRO");
    const enterpriseOpen: PlanCatalog = {
      ...repriced,
      ENTERPRISE: { ...repriced.ENTERPRISE, comingSoon: false },
    };
    expect(recommendedPlan(enterpriseOpen, 5000)).toBe("ENTERPRISE");
  });

  it("recommends the most popular open plan when the size is unknown", () => {
    expect(recommendedPlan(DEFAULT_PLANS)).toBe("PRO");
  });
});
