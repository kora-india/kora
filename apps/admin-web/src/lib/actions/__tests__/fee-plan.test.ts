import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
// Next.js resolves "server-only" at build time; vitest can't.
vi.mock("server-only", () => ({}));
import { prisma, purgeSchool } from "@schoolos/db";
import { auth } from "@schoolos/auth";
import {
  getStudentFeePlan,
  removeConcession,
  saveConcession,
  saveFeePlan,
  setFeeHeadActive,
} from "../fee-plan";
import { generateMonthlyFees } from "../fee-generator";

const schoolId = `feeplan-${Math.random().toString(36).slice(2, 8)}`;

const signInAs = (id: string, role: string) =>
  vi.mocked(auth).mockResolvedValue({
    user: { id, schoolId, role, name: role },
  } as any);

describe("the fee plan grid and concessions", () => {
  let adminId: string;
  let teacherId: string;
  let sessionId: string;
  let standard: string;
  const cls: Record<4 | 5 | 6, string> = { 4: "", 5: "", 6: "" };
  const pupil: Record<4 | 5 | 6, string> = { 4: "", 5: "", 6: "" };
  const head: Record<string, string> = {};

  /** Which structure billing uses for a class, with its amounts by head name. */
  const planOf = async (classId: string) => {
    const a = await prisma.classFeeStructure.findFirst({
      where: { classId, structure: { sessionId, status: "ACTIVE" } },
      orderBy: { createdAt: "desc" },
      include: {
        structure: { include: { items: { include: { component: true } } } },
      },
    });
    if (!a) return null;
    return {
      id: a.structureId,
      name: a.structure.name,
      amounts: Object.fromEntries(
        a.structure.items.map((i) => [
          i.component.name,
          i.amount === null ? "default" : Number(i.amount),
        ]),
      ),
    };
  };

  beforeAll(async () => {
    await prisma.school.create({
      data: {
        id: schoolId,
        name: "Plan School",
        subdomain: schoolId,
        plan: "ENTERPRISE",
      },
    });
    const user = (role: "SCHOOL_ADMIN" | "TEACHER") =>
      prisma.user.create({
        data: {
          email: `${role}-${schoolId}@t.test`,
          name: role,
          password: "x",
          role,
          schoolId,
        },
      });
    adminId = (await user("SCHOOL_ADMIN")).id;
    teacherId = (await user("TEACHER")).id;

    sessionId = (
      await prisma.academicSession.create({
        data: {
          schoolId,
          name: "2026-27",
          startDate: new Date("2026-04-01"),
          endDate: new Date("2027-03-31"),
          isCurrent: true,
        },
      })
    ).id;

    for (const [name, amount, frequency, category] of [
      ["Tuition Fee", 2000, "MONTHLY", null],
      ["Computer Fee", 300, "MONTHLY", null],
      ["Annual Charges", 3000, "YEARLY", null],
      ["Transport Fee", 0, "MONTHLY", "TRANSPORT"],
      ["Late Fee", 50, "MONTHLY", "LATE_FEE"],
    ] as const) {
      head[name] = (
        await prisma.feeComponent.create({
          data: { schoolId, name, amount, frequency, category },
        })
      ).id;
    }

    // One structure shared by three classes, as the setup wizard makes it.
    standard = (
      await prisma.feeStructure.create({
        data: {
          schoolId,
          sessionId,
          name: "Standard fees",
          items: {
            create: [
              { componentId: head["Tuition Fee"], amount: 2000 },
              { componentId: head["Computer Fee"] },
              { componentId: head["Annual Charges"], amount: 3000 },
            ],
          },
        },
      })
    ).id;
    for (const g of [4, 5, 6] as const) {
      const c = await prisma.class.create({
        data: { schoolId, name: `Grade ${g}`, grade: g },
      });
      cls[g] = c.id;
      const section = await prisma.section.create({
        data: { schoolId, classId: c.id, name: "A" },
      });
      await prisma.classFeeStructure.create({
        data: { classId: c.id, structureId: standard },
      });
      pupil[g] = (
        await prisma.student.create({
          data: {
            schoolId,
            classId: c.id,
            sectionId: section.id,
            rollNumber: "1",
            admissionNumber: `ADM-${g}`,
            name: `Pupil ${g}`,
            parentName: "Parent",
            parentPhone: "9000000000",
          },
        })
      ).id;
    }
    signInAs(adminId, "SCHOOL_ADMIN");
  });

  afterAll(async () => {
    await purgeSchool(prisma, schoolId);
  });

  const row = (classId: string, amounts: Record<string, number | null>) => ({
    classId,
    amounts: Object.fromEntries(
      Object.entries(amounts).map(([name, amount]) => [head[name], amount]),
    ),
  });

  it("gives a class its own fees when it shared them, leaving the others alone", async () => {
    const res = await saveFeePlan({
      sessionId,
      rows: [
        row(cls[5], {
          "Tuition Fee": 2500,
          "Computer Fee": 300,
          "Annual Charges": 3000,
        }),
      ],
    });
    expect(res).toEqual({ success: true, changed: 1 });

    expect(await planOf(cls[5])).toMatchObject({
      name: "Grade 5 fees",
      // Computer Fee still follows the fee head's own amount (₹300).
      amounts: {
        "Tuition Fee": 2500,
        "Computer Fee": "default",
        "Annual Charges": 3000,
      },
    });
    for (const g of [4, 6] as const) {
      expect(await planOf(cls[g])).toMatchObject({
        id: standard,
        amounts: {
          "Tuition Fee": 2000,
          "Computer Fee": "default",
          "Annual Charges": 3000,
        },
      });
    }
  });

  it("edits a class's own fees in place, and skips classes that didn't change", async () => {
    const before = (await planOf(cls[5]))!.id;
    const res = await saveFeePlan({
      sessionId,
      rows: [
        row(cls[5], {
          "Tuition Fee": 2600,
          "Computer Fee": 300,
          "Annual Charges": null,
        }),
        // The same as now: not a change.
        row(cls[4], {
          "Tuition Fee": 2000,
          "Computer Fee": 300,
          "Annual Charges": 3000,
        }),
      ],
    });
    expect(res).toEqual({ success: true, changed: 1 });
    expect(await planOf(cls[5])).toEqual({
      id: before,
      name: "Grade 5 fees",
      amounts: { "Tuition Fee": 2600, "Computer Fee": "default" },
    });
    expect((await planOf(cls[4]))!.id).toBe(standard);
  });

  it("stops billing a class whose fees are all cleared", async () => {
    await saveFeePlan({
      sessionId,
      rows: [
        row(cls[6], {
          "Tuition Fee": null,
          "Computer Fee": 0,
          "Annual Charges": null,
        }),
      ],
    });
    expect(await planOf(cls[6])).toBeNull();
    // Grade 4 still uses the shared structure, so it stays.
    expect(
      await prisma.feeStructure.findUnique({ where: { id: standard } }),
    ).toMatchObject({
      status: "ACTIVE",
    });
  });

  it("edits a shared structure in place once only one class uses it", async () => {
    await saveFeePlan({
      sessionId,
      rows: [
        row(cls[4], {
          "Tuition Fee": 2100,
          "Computer Fee": 300,
          "Annual Charges": 3000,
        }),
      ],
    });
    expect(await planOf(cls[4])).toMatchObject({
      id: standard,
      amounts: { "Tuition Fee": 2100, "Computer Fee": "default" },
    });
  });

  it("retires a structure once no class uses it", async () => {
    await saveFeePlan({
      sessionId,
      rows: [
        row(cls[4], {
          "Tuition Fee": null,
          "Computer Fee": null,
          "Annual Charges": null,
        }),
      ],
    });
    expect(await planOf(cls[4])).toBeNull();
    expect(
      await prisma.feeStructure.findUnique({ where: { id: standard } }),
    ).toMatchObject({ status: "INACTIVE" });
  });

  it("keeps heads the grid didn't send", async () => {
    const own = (await planOf(cls[5]))!.id;
    await prisma.feeStructureItem.create({
      data: {
        structureId: own,
        componentId: head["Transport Fee"],
        amount: 700,
      },
    });
    await saveFeePlan({
      sessionId,
      rows: [row(cls[5], { "Tuition Fee": 2650, "Computer Fee": 300 })],
    });
    expect((await planOf(cls[5]))!.amounts).toEqual({
      "Tuition Fee": 2650,
      "Computer Fee": "default",
      "Transport Fee": 700,
    });
    // Clearing it in the grid removes it.
    await saveFeePlan({
      sessionId,
      rows: [row(cls[5], { "Transport Fee": null, "Tuition Fee": 2600 })],
    });
    expect((await planOf(cls[5]))!.amounts).toEqual({
      "Tuition Fee": 2600,
      "Computer Fee": "default",
    });
  });

  it("refuses bad amounts and other people", async () => {
    expect(
      await saveFeePlan({
        sessionId,
        rows: [row(cls[5], { "Tuition Fee": -5 })],
      }),
    ).toEqual({ error: "Amounts can't be negative" });
    expect(await saveFeePlan({ sessionId, rows: [] })).toEqual({
      error: "Nothing to save",
    });

    signInAs(teacherId, "TEACHER");
    expect(
      await saveFeePlan({
        sessionId,
        rows: [row(cls[5], { "Tuition Fee": 1 })],
      }),
    ).toHaveProperty("error");
    expect(
      await saveConcession({
        studentId: pupil[5],
        sessionId,
        componentId: head["Tuition Fee"],
        kind: "EXEMPT",
      }),
    ).toHaveProperty("error");
    signInAs(adminId, "SCHOOL_ADMIN");
  });

  describe("concessions", () => {
    const concessionOf = () =>
      prisma.studentFeeOverride.findUniqueOrThrow({
        where: {
          studentId_sessionId_componentId: {
            studentId: pupil[5],
            sessionId,
            componentId: head["Tuition Fee"],
          },
        },
      });

    it("switching kind clears the old one", async () => {
      const save = (kind: string, value?: number) =>
        saveConcession({
          studentId: pupil[5],
          sessionId,
          componentId: head["Tuition Fee"],
          kind,
          value,
          note: "Sibling",
        });
      expect(await save("FIXED", 1500)).toEqual({ success: true });
      expect(await concessionOf()).toMatchObject({
        isExempt: false,
        remarks: "Sibling",
      });
      expect(Number((await concessionOf()).amount)).toBe(1500);

      await save("DISCOUNT", 400);
      const discount = await concessionOf();
      expect(discount.amount).toBeNull();
      expect(Number(discount.discountAmount)).toBe(400);

      await save("EXEMPT");
      const exempt = await concessionOf();
      expect(exempt).toMatchObject({ isExempt: true, amount: null });
      expect(Number(exempt.discountAmount)).toBe(0);

      expect(await save("DISCOUNT")).toEqual({ error: "Enter an amount" });
      await save("DISCOUNT", 500);
    });

    it("leaves bus and late fees to Transport and Rules", async () => {
      const on = (name: string) =>
        saveConcession({
          studentId: pupil[5],
          sessionId,
          componentId: head[name],
          kind: "EXEMPT",
        });
      expect(await on("Transport Fee")).toEqual({
        error: "Bus fees are set per stop in Transport",
      });
      expect(await on("Late Fee")).toEqual({
        error: "Late fees are set under Rules",
      });
    });

    it("shows on the student's record exactly what billing then charges", async () => {
      const plan = await getStudentFeePlan(pupil[5]);
      if ("error" in plan) throw new Error(plan.error);
      expect(plan.hasPlan).toBe(true);
      expect(plan.lines.map((l) => [l.name, l.classAmount, l.amount])).toEqual([
        ["Computer Fee", 300, 300],
        ["Tuition Fee", 2600, 2100],
      ]);
      // Concessions can go on plan heads only.
      expect(plan.heads.map((h) => h.name).sort()).toEqual([
        "Annual Charges",
        "Computer Fee",
        "Tuition Fee",
      ]);

      const res = await generateMonthlyFees(
        sessionId,
        [cls[5]],
        "April 2026",
        "2026-04-10",
        "2026-04",
      );
      expect(res).toMatchObject({ generatedCount: 1 });
      const charge = await prisma.feeCharge.findFirstOrThrow({
        where: { studentId: pupil[5], periodKey: "2026-04" },
        include: { items: { include: { component: true } } },
      });
      const billed = Object.fromEntries(
        charge.items.map((i) => [i.component.name, Number(i.amount)]),
      );
      expect(billed).toEqual(
        Object.fromEntries(plan.lines.map((l) => [l.name, l.amount])),
      );
    });

    it("can be removed", async () => {
      const { id } = await concessionOf();
      expect(await removeConcession(id)).toEqual({ success: true });
      expect(
        await prisma.studentFeeOverride.count({
          where: { studentId: pupil[5] },
        }),
      ).toBe(0);
    });
  });

  it("stops and restarts charging a fee head", async () => {
    expect(await setFeeHeadActive(head["Computer Fee"], false)).toEqual({
      success: true,
    });
    const plan = await getStudentFeePlan(pupil[5]);
    if ("error" in plan) throw new Error(plan.error);
    expect(plan.lines.map((l) => l.name)).toEqual(["Tuition Fee"]);
    await setFeeHeadActive(head["Computer Fee"], true);
  });

  it("only shows a student's fees to people with fee access", async () => {
    signInAs(teacherId, "TEACHER");
    expect(await getStudentFeePlan(pupil[5])).toHaveProperty("error");
    signInAs(adminId, "SCHOOL_ADMIN");
  });
});
