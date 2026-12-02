"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma, type Prisma } from "@schoolos/db";
import {
  isError,
  requirePermission,
  requireSchoolAdmin,
} from "@/lib/auth-guard";
import { invalidateCache } from "@/lib/redis";
import { actionErrorMessage } from "@/lib/action-errors";
import { classLabel, logActivity, money } from "@/lib/activity";
import {
  compareHeads,
  isPlanHead,
  isTransportHead,
  studentFeeLines,
  type StudentFeeLine,
} from "@/lib/fees/fee-plan";

/**
 * The fee plan as schools see it: one amount per class and fee head, and
 * concessions for single students.
 *
 * Underneath it's still fee structures (one per class per session) and
 * student overrides, which the monthly billing engine reads unchanged.
 */

async function feeSetupUser() {
  const access = await requireSchoolAdmin();
  return isError(access) ? null : access;
}

async function refreshFees(schoolId: string) {
  await Promise.all([
    invalidateCache(`cache:${schoolId}:feeStructures:*`),
    invalidateCache(`cache:${schoolId}:feeComponents:*`),
    invalidateCache(`cache:${schoolId}:classes:*`),
    invalidateCache(`cache:${schoolId}:students:*`),
    invalidateCache(`cache:${schoolId}:dashboard`),
  ]);
  revalidatePath("/fees");
  revalidatePath("/classes");
}

// --- Saving the class × fee head grid -----------------------------------------

const amountSchema = z
  .number({ invalid_type_error: "Amounts must be numbers" })
  .min(0, "Amounts can't be negative")
  .max(10_000_000, "That amount is too large")
  .nullable();

const FeePlanSchema = z.object({
  sessionId: z.string().min(1),
  /** Only the classes that changed. A head left out of `amounts` is kept. */
  rows: z
    .array(
      z.object({
        classId: z.string().min(1),
        /** Per fee head: the amount, or null (or 0) to stop charging it. */
        amounts: z.record(z.string().min(1), amountSchema),
      }),
    )
    .min(1, "Nothing to save")
    .max(200),
});

type Tx = Prisma.TransactionClient;

/** A structure name not yet used in the session: "Class 5 fees", "Class 5 fees (2)". */
async function freeStructureName(tx: Tx, sessionId: string, base: string) {
  const taken = new Set(
    (
      await tx.feeStructure.findMany({
        where: { sessionId, name: { startsWith: base } },
        select: { name: true },
      })
    ).map((s) => s.name),
  );
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    if (!taken.has(`${base} (${n})`)) return `${base} (${n})`;
  }
}

/**
 * Saves what each class pays. A class's own structure is edited in place; a
 * class sharing one with other classes gets its own copy, so the others
 * don't change. Clearing every amount stops billing the class. Bills already
 * made keep their amounts.
 */
export async function saveFeePlan(input: unknown) {
  const user = await feeSetupUser();
  if (!user) return { error: "Unauthorized" };
  const parsed = FeePlanSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Invalid fee plan" };
  }
  const { sessionId, rows } = parsed.data;
  const schoolId = user.schoolId;

  try {
    const [session, classes, heads] = await Promise.all([
      prisma.academicSession.findFirst({
        where: { id: sessionId, schoolId },
        select: { id: true, name: true },
      }),
      prisma.class.findMany({
        where: { schoolId, id: { in: rows.map((r) => r.classId) } },
        select: { id: true, name: true },
      }),
      prisma.feeComponent.findMany({
        where: {
          schoolId,
          id: { in: [...new Set(rows.flatMap((r) => Object.keys(r.amounts)))] },
        },
        select: { id: true },
      }),
    ]);
    if (!session) return { error: "Academic year not found in your school" };
    if (classes.length !== new Set(rows.map((r) => r.classId)).size) {
      return { error: "One or more classes not found in your school" };
    }
    const headIds = new Set(heads.map((h) => h.id));
    if (
      rows.some((r) => Object.keys(r.amounts).some((id) => !headIds.has(id)))
    ) {
      return { error: "One or more fee heads not found in your school" };
    }
    const className = new Map(classes.map((c) => [c.id, c.name]));

    const changed = await prisma.$transaction(
      async (tx) => {
        const changedClasses: string[] = [];
        const orphanCandidates = new Set<string>();

        for (const row of rows) {
          // The structure billing uses: the latest active one in the session.
          const assignments = await tx.classFeeStructure.findMany({
            where: {
              classId: row.classId,
              structure: { schoolId, sessionId },
            },
            orderBy: { createdAt: "desc" },
            include: {
              structure: {
                include: {
                  items: {
                    include: { component: { select: { amount: true } } },
                  },
                  _count: { select: { classAssignments: true } },
                },
              },
            },
          });
          const current = assignments.find(
            (a) => a.structure.status === "ACTIVE",
          )?.structure;

          // Heads the grid didn't send (e.g. hidden ones) stay as they are. A
          // head whose amount follows the fee head's own amount (stored as
          // null) keeps doing so while the grid shows that same amount.
          const currentItems = new Map(
            (current?.items ?? []).map((i) => [i.componentId, i]),
          );
          const items: {
            componentId: string;
            amount: Prisma.Decimal | number | null;
          }[] = (current?.items ?? [])
            .filter((i) => !(i.componentId in row.amounts))
            .map((i) => ({ componentId: i.componentId, amount: i.amount }));
          for (const [componentId, amount] of Object.entries(row.amounts)) {
            if (amount === null || amount <= 0) continue;
            const existing = currentItems.get(componentId);
            const followsDefault =
              existing?.amount === null &&
              Number(existing.component.amount) === amount;
            items.push({ componentId, amount: followsDefault ? null : amount });
          }

          if (!current && items.length === 0) continue;
          const same =
            current &&
            items.length === current.items.length &&
            items.every((i) => {
              const was = currentItems.get(i.componentId);
              if (!was) return false;
              return was.amount === null || i.amount === null
                ? was.amount === i.amount
                : Number(was.amount) === Number(i.amount);
            });
          if (same) continue;
          changedClasses.push(className.get(row.classId)!);
          for (const a of assignments) orphanCandidates.add(a.structureId);

          if (items.length === 0) {
            // No fees: the class isn't billed this session.
            await tx.classFeeStructure.deleteMany({
              where: { id: { in: assignments.map((a) => a.id) } },
            });
            continue;
          }

          if (current && current._count.classAssignments === 1) {
            await tx.feeStructureItem.deleteMany({
              where: { structureId: current.id },
            });
            await tx.feeStructureItem.createMany({
              data: items.map((i) => ({ ...i, structureId: current.id })),
            });
            // Older assignments of this class in the session would be ignored
            // by billing anyway; drop them so there's one answer.
            await tx.classFeeStructure.deleteMany({
              where: {
                id: {
                  in: assignments
                    .filter((a) => a.structureId !== current.id)
                    .map((a) => a.id),
                },
              },
            });
            continue;
          }

          const created = await tx.feeStructure.create({
            data: {
              schoolId,
              sessionId,
              name: await freeStructureName(
                tx,
                sessionId,
                `${className.get(row.classId)} fees`,
              ),
              items: { create: items },
            },
          });
          await tx.classFeeStructure.deleteMany({
            where: { id: { in: assignments.map((a) => a.id) } },
          });
          await tx.classFeeStructure.create({
            data: { classId: row.classId, structureId: created.id },
          });
        }

        // A structure no class uses any more is retired, so copying a year
        // forward doesn't bring it back.
        if (orphanCandidates.size > 0) {
          await tx.feeStructure.updateMany({
            where: {
              id: { in: [...orphanCandidates] },
              schoolId,
              classAssignments: { none: {} },
            },
            data: { status: "INACTIVE" },
          });
        }
        return changedClasses;
      },
      { maxWait: 10_000, timeout: 60_000 },
    );

    await refreshFees(schoolId);
    if (changed.length > 0) {
      await logActivity(user, {
        action: "fee_plan.save",
        module: "fees",
        summary: `Changed fees for ${changed.map((n) => classLabel(n)).join(", ")} (${session.name})`,
        details: { sessionId, classes: changed.length },
      });
    }
    return { success: true as const, changed: changed.length };
  } catch (e: any) {
    return { error: actionErrorMessage(e) };
  }
}

// --- Fee heads -----------------------------------------------------------------

/** Stops billing a fee head (bills already made keep it), or starts again. */
export async function setFeeHeadActive(componentId: string, active: boolean) {
  const user = await feeSetupUser();
  if (!user) return { error: "Unauthorized" };
  if (typeof active !== "boolean") return { error: "Invalid request" };

  try {
    const head = await prisma.feeComponent.findFirst({
      where: { id: componentId, schoolId: user.schoolId },
    });
    if (!head) return { error: "Fee head not found in your school" };
    await prisma.feeComponent.update({
      where: { id: head.id },
      data: { isActive: active },
    });
    await refreshFees(user.schoolId);
    await logActivity(user, {
      action: active ? "fee_component.activate" : "fee_component.deactivate",
      module: "fees",
      summary: `${active ? "Started" : "Stopped"} charging ${head.name}`,
      entityType: "FeeComponent",
      entityId: head.id,
    });
    return { success: true as const };
  } catch (e: any) {
    return { error: actionErrorMessage(e) };
  }
}

// --- Concessions ------------------------------------------------------------------

const ConcessionSchema = z
  .object({
    studentId: z.string().min(1),
    sessionId: z.string().min(1),
    componentId: z.string().min(1),
    /** DISCOUNT: ₹ off each bill. FIXED: pays this instead. EXEMPT: pays nothing. */
    kind: z.enum(["DISCOUNT", "FIXED", "EXEMPT"]),
    value: z.coerce
      .number({ invalid_type_error: "Enter an amount" })
      .min(0, "The amount can't be negative")
      .max(10_000_000, "That amount is too large")
      .optional(),
    note: z
      .string()
      .trim()
      .max(200, "Keep the note under 200 characters")
      .optional(),
  })
  .refine(
    (d) => d.kind === "EXEMPT" || (d.value !== undefined && d.value > 0),
    {
      message: "Enter an amount",
      path: ["value"],
    },
  );

/** Gives one student a discount, a fixed amount, or an exemption for a fee head. */
export async function saveConcession(input: unknown) {
  const user = await feeSetupUser();
  if (!user) return { error: "Unauthorized" };
  const parsed = ConcessionSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Invalid concession" };
  }
  const { studentId, sessionId, componentId, kind, value, note } = parsed.data;

  try {
    const [student, session, head] = await Promise.all([
      prisma.student.findFirst({
        where: { id: studentId, schoolId: user.schoolId },
        select: { id: true, name: true },
      }),
      prisma.academicSession.findFirst({
        where: { id: sessionId, schoolId: user.schoolId },
        select: { id: true, name: true },
      }),
      prisma.feeComponent.findFirst({
        where: { id: componentId, schoolId: user.schoolId },
        select: { id: true, name: true, category: true },
      }),
    ]);
    if (!student) return { error: "Student not found in your school" };
    if (!session) return { error: "Academic year not found in your school" };
    if (!head) return { error: "Fee head not found in your school" };
    if (!isPlanHead(head)) {
      return {
        error: isTransportHead(head)
          ? "Bus fees are set per stop in Transport"
          : "Late fees are set under Rules",
      };
    }

    const data = {
      isExempt: kind === "EXEMPT",
      discountAmount: kind === "DISCOUNT" ? value! : 0,
      amount: kind === "FIXED" ? value! : null,
      remarks: note || null,
    };
    await prisma.studentFeeOverride.upsert({
      where: {
        studentId_sessionId_componentId: { studentId, sessionId, componentId },
      },
      create: { studentId, sessionId, componentId, ...data },
      update: data,
    });

    await refreshFees(user.schoolId);
    await logActivity(user, {
      action: "fee_override.save",
      module: "fees",
      summary:
        kind === "EXEMPT"
          ? `Exempted ${student.name} from ${head.name} (${session.name})`
          : kind === "FIXED"
            ? `Set ${head.name} for ${student.name} to ${money(value)} (${session.name})`
            : `Gave ${student.name} ${money(value)} off ${head.name} (${session.name})`,
      entityType: "Student",
      entityId: student.id,
      details: { componentId, sessionId, kind, value: value ?? null },
    });
    return { success: true as const };
  } catch (e: any) {
    return { error: actionErrorMessage(e) };
  }
}

export async function removeConcession(concessionId: string) {
  const user = await feeSetupUser();
  if (!user) return { error: "Unauthorized" };

  try {
    const concession = await prisma.studentFeeOverride.findFirst({
      where: { id: concessionId, student: { schoolId: user.schoolId } },
      include: {
        student: { select: { id: true, name: true } },
        component: { select: { name: true } },
      },
    });
    if (!concession) return { error: "Concession not found in your school" };
    await prisma.studentFeeOverride.delete({ where: { id: concession.id } });

    await refreshFees(user.schoolId);
    await logActivity(user, {
      action: "fee_override.remove",
      module: "fees",
      summary: `Removed ${concession.student.name}'s concession on ${concession.component.name}`,
      entityType: "Student",
      entityId: concession.student.id,
    });
    return { success: true as const };
  } catch (e: any) {
    return { error: actionErrorMessage(e) };
  }
}

// --- One student's fees ----------------------------------------------------------------

export interface StudentFeePlan {
  session: { id: string; name: string } | null;
  className: string;
  /** Whether the class has fees set for the session. */
  hasPlan: boolean;
  lines: StudentFeeLine[];
  concessions: {
    id: string;
    componentId: string;
    name: string;
    isExempt: boolean;
    discountAmount: number;
    amount: number | null;
    note: string | null;
  }[];
  /** Heads a concession can be given on. */
  heads: {
    id: string;
    name: string;
    frequency: string;
    classAmount: number | null;
  }[];
}

/** What a student pays in the current academic year, and why. */
export async function getStudentFeePlan(
  studentId: string,
): Promise<StudentFeePlan | { error: string }> {
  const access = await requirePermission("fees");
  if (isError(access)) return access;

  const student = await prisma.student.findFirst({
    where: { id: studentId, schoolId: access.schoolId },
    select: { id: true, classId: true, class: { select: { name: true } } },
  });
  if (!student) return { error: "Student not found in your school" };

  const session = await prisma.academicSession.findFirst({
    where: { schoolId: access.schoolId, isCurrent: true },
    select: { id: true, name: true },
  });
  const empty: StudentFeePlan = {
    session,
    className: student.class.name,
    hasPlan: false,
    lines: [],
    concessions: [],
    heads: [],
  };
  if (!session) return empty;

  const [assignment, overrides, transport, heads] = await Promise.all([
    prisma.classFeeStructure.findFirst({
      where: {
        classId: student.classId,
        structure: {
          schoolId: access.schoolId,
          sessionId: session.id,
          status: "ACTIVE",
        },
      },
      orderBy: { createdAt: "desc" },
      include: {
        structure: { include: { items: { include: { component: true } } } },
      },
    }),
    prisma.studentFeeOverride.findMany({
      where: { studentId, sessionId: session.id },
      include: { component: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.studentTransport.findFirst({
      where: { studentId, sessionId: session.id, status: "ACTIVE" },
      select: { monthlyFee: true },
    }),
    prisma.feeComponent.findMany({
      where: { schoolId: access.schoolId, isActive: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const planItems = (assignment?.structure.items ?? [])
    .map((i) => ({
      componentId: i.componentId,
      name: i.component.name,
      category: i.component.category,
      frequency: i.component.frequency,
      amount: Number(i.amount ?? i.component.amount),
      isActive: i.component.isActive,
    }))
    .sort(compareHeads);
  const classAmount = new Map(planItems.map((i) => [i.componentId, i.amount]));
  const concessions = overrides.map((o) => ({
    componentId: o.componentId,
    isExempt: o.isExempt,
    discountAmount: Number(o.discountAmount),
    amount: o.amount === null ? null : Number(o.amount),
  }));

  return {
    session,
    className: student.class.name,
    hasPlan: Boolean(assignment),
    lines: studentFeeLines({
      planItems,
      concessions,
      extraHeads: overrides.map((o) => ({
        componentId: o.componentId,
        name: o.component.name,
        category: o.component.category,
        frequency: o.component.frequency,
        isActive: o.component.isActive,
      })),
      transportFare: Number(transport?.monthlyFee ?? 0),
    }),
    concessions: overrides.map((o) => ({
      id: o.id,
      componentId: o.componentId,
      name: o.component.name,
      isExempt: o.isExempt,
      discountAmount: Number(o.discountAmount),
      amount: o.amount === null ? null : Number(o.amount),
      note: o.remarks,
    })),
    heads: heads.filter(isPlanHead).map((h) => ({
      id: h.id,
      name: h.name,
      frequency: h.frequency,
      classAmount: classAmount.get(h.id) ?? null,
    })),
  };
}
