import { describe, expect, it } from "vitest";
import {
  applyConcession,
  describeConcession,
  frequencyLabel,
  isLateFeeHead,
  isPlanHead,
  isTransportHead,
  planTotals,
  sessionMonths,
  studentFeeLines,
  timesPerSession,
} from "../fees/fee-plan";

const rupees = (n: number) => `₹${n}`;
const none = {
  componentId: "x",
  isExempt: false,
  discountAmount: 0,
  amount: null,
};

describe("which fee heads belong in the fee plan", () => {
  it("leaves out the bus head, however it was named", () => {
    expect(isTransportHead({ name: "Transport Fee" })).toBe(true);
    expect(isTransportHead({ name: " transport fee " })).toBe(true);
    expect(isTransportHead({ name: "Bus", category: "Transport" })).toBe(true);
    expect(isTransportHead({ name: "Bus", category: "TRANSPORT" })).toBe(true);
    expect(isPlanHead({ name: "Transport Fee" })).toBe(false);
  });

  it("leaves out the late fine", () => {
    expect(isLateFeeHead({ name: "Late Fee", category: "LATE_FEE" })).toBe(
      true,
    );
    expect(isPlanHead({ name: "Late Fee", category: "LATE_FEE" })).toBe(false);
  });

  it("keeps every other head", () => {
    expect(isPlanHead({ name: "Tuition Fee", category: "Academic" })).toBe(
      true,
    );
    expect(isPlanHead({ name: "Transport Club" })).toBe(true);
  });
});

describe("how often a head is billed", () => {
  it("counts the times in a session", () => {
    expect(timesPerSession("MONTHLY")).toBe(12);
    expect(timesPerSession("QUARTERLY")).toBe(4);
    expect(timesPerSession("HALF_YEARLY")).toBe(2);
    expect(timesPerSession("YEARLY")).toBe(1);
    // Once per student, not per year; custom only when billed by hand.
    expect(timesPerSession("ONE_TIME")).toBe(0);
    expect(timesPerSession("CUSTOM")).toBe(0);
    expect(timesPerSession("QUARTERLY", 10)).toBe(4);
  });

  it("measures a session in calendar months", () => {
    expect(sessionMonths("2026-04-01", "2027-03-31")).toBe(12);
    expect(sessionMonths("2026-06-01", "2027-03-31")).toBe(10);
  });

  it("names frequencies the way schools say them", () => {
    expect(frequencyLabel("MONTHLY")).toBe("Every month");
    expect(frequencyLabel("ONE_TIME")).toBe("Once, when a student joins");
    expect(frequencyLabel("CUSTOM")).toBe("Only when billed by hand");
  });
});

describe("a class's totals", () => {
  it("adds up each month, the whole year and what's paid once", () => {
    const totals = planTotals([
      { frequency: "MONTHLY", amount: 2000 },
      { frequency: "MONTHLY", amount: 300 },
      { frequency: "QUARTERLY", amount: 600 },
      { frequency: "YEARLY", amount: 3000 },
      { frequency: "ONE_TIME", amount: 5000 },
      { frequency: "MONTHLY", amount: 0 },
    ]);
    expect(totals).toEqual({
      monthly: 2300,
      session: 2300 * 12 + 600 * 4 + 3000,
      once: 5000,
    });
  });
});

describe("what a concession does", () => {
  it("matches the billing engine", () => {
    expect(applyConcession(2000, null)).toBe(2000);
    expect(applyConcession(2000, { ...none, discountAmount: 500 })).toBe(1500);
    expect(applyConcession(2000, { ...none, amount: 1200 })).toBe(1200);
    expect(
      applyConcession(2000, { ...none, amount: 1200, discountAmount: 200 }),
    ).toBe(1000);
    expect(applyConcession(2000, { ...none, discountAmount: 2500 })).toBe(0);
    expect(
      applyConcession(2000, { ...none, isExempt: true, amount: 900 }),
    ).toBe(0);
    expect(applyConcession(null, { ...none, amount: 800 })).toBe(800);
  });

  it("describes it in plain words", () => {
    expect(
      describeConcession(
        { isExempt: true, discountAmount: 0, amount: null },
        rupees,
      ),
    ).toBe("Doesn't pay");
    expect(
      describeConcession(
        { isExempt: false, discountAmount: 500, amount: null },
        rupees,
      ),
    ).toBe("₹500 off");
    expect(
      describeConcession(
        { isExempt: false, discountAmount: 0, amount: 1500 },
        rupees,
      ),
    ).toBe("Pays ₹1500");
  });
});

describe("what one student pays", () => {
  const planItems = [
    {
      componentId: "tuition",
      name: "Tuition Fee",
      frequency: "MONTHLY",
      amount: 2000,
    },
    {
      componentId: "lab",
      name: "Computer Fee",
      frequency: "MONTHLY",
      amount: 300,
    },
    {
      componentId: "old",
      name: "Old Fee",
      frequency: "MONTHLY",
      amount: 100,
      isActive: false,
    },
  ];

  it("applies concessions to the class's fees and skips stopped heads", () => {
    const lines = studentFeeLines({
      planItems,
      concessions: [{ ...none, componentId: "tuition", discountAmount: 500 }],
    });
    expect(lines.map((l) => [l.componentId, l.classAmount, l.amount])).toEqual([
      ["tuition", 2000, 1500],
      ["lab", 300, 300],
    ]);
  });

  it("keeps an exempt line, paying nothing, so the reason shows", () => {
    const lines = studentFeeLines({
      planItems,
      concessions: [{ ...none, componentId: "lab", isExempt: true }],
    });
    expect(lines.find((l) => l.componentId === "lab")?.amount).toBe(0);
  });

  it("adds a head only this student pays, when it has an amount", () => {
    const extraHeads = [
      { componentId: "hostel", name: "Hostel", frequency: "MONTHLY" },
      { componentId: "music", name: "Music", frequency: "MONTHLY" },
    ];
    const lines = studentFeeLines({
      planItems,
      extraHeads,
      concessions: [
        { ...none, componentId: "hostel", amount: 4000 },
        // A discount alone on a head the class doesn't pay charges nothing.
        { ...none, componentId: "music", discountAmount: 100 },
      ],
    });
    expect(lines.find((l) => l.componentId === "hostel")).toMatchObject({
      classAmount: null,
      amount: 4000,
    });
    expect(lines.some((l) => l.componentId === "music")).toBe(false);
  });

  it("adds the bus fare, unless the class plan still prices transport", () => {
    const withFare = studentFeeLines({
      planItems,
      concessions: [],
      transportFare: 900,
    });
    expect(withFare.at(-1)).toMatchObject({ isTransport: true, amount: 900 });

    const planned = studentFeeLines({
      planItems: [
        ...planItems,
        {
          componentId: "bus",
          name: "Bus",
          category: "TRANSPORT",
          frequency: "MONTHLY",
          amount: 700,
        },
      ],
      concessions: [],
      transportFare: 900,
    });
    expect(planned.filter((l) => l.isTransport).map((l) => l.amount)).toEqual([
      700,
    ]);

    // An older concession charging the bus head also replaces the fare.
    const charged = studentFeeLines({
      planItems,
      extraHeads: [
        { componentId: "bus", name: "Transport Fee", frequency: "MONTHLY" },
      ],
      concessions: [{ ...none, componentId: "bus", amount: 1500 }],
      transportFare: 900,
    });
    expect(charged.filter((l) => l.isTransport).map((l) => l.amount)).toEqual([
      1500,
    ]);
  });
});
