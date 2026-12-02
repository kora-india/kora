"use server";

import { z } from "zod";
import { prisma } from "@schoolos/db";
import {
  isError,
  requirePermission,
  requireSchoolAdmin,
} from "@/lib/auth-guard";
import { checkClassLimit } from "@/lib/plan-limits";
import { getPlanCatalog } from "@/lib/plan-catalog";
import { getPlan } from "@/lib/plans";
import { revalidatePath } from "next/cache";
import { invalidateCache } from "@/lib/redis";
import {
  admissionNumberCandidates,
  admissionSettingsFor,
} from "@/lib/admission-number";
import {
  classMatchKey,
  displayOrderForClassName,
  parseImportDate,
  rollNumberKey,
} from "@/lib/student-import-helpers";
import { actionErrorMessage } from "@/lib/action-errors";
import { logActivity } from "@/lib/activity";
import { ApaarIdSchema, PanSchema } from "@/lib/student-ids";
import {
  applyExtraValues,
  loadStudentFields,
} from "@/lib/students/extra-fields-server";
import type { ExtraValues } from "@/lib/students/extra-fields";

/** Spreadsheets give numbers for phones and pincodes; read them as text. */
const cell = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (typeof v === "number" ? String(v) : v), schema);
/** A required text cell, with one message whether it's absent or blank. */
const required = (missing: string) =>
  cell(
    z
      .string({ required_error: missing, invalid_type_error: missing })
      .trim()
      .min(1, missing),
  );
const optional = cell(z.string().trim().max(200).nullish());

const importStudentSchema = z.object({
  name: required("Student name is missing"),
  classId: required("Class is missing"),
  sectionId: required("Section is missing"),
  parentName: required("Parent name is missing"),
  parentPhone: required("Parent phone is missing"),
  admissionNumber: z.string().nullish(),
  rollNumber: z.string().nullish(),
  dateOfBirth: z.union([z.string(), z.number()]).nullish(),
  gender: z
    .enum(["MALE", "FEMALE", "OTHER"], {
      errorMap: () => ({ message: "Gender must be Male, Female or Other" }),
    })
    .nullish()
    .default("MALE"),
  parentEmail: z
    .string()
    .trim()
    .email("Parent email isn't a valid email address")
    .nullish()
    .or(z.literal("")),
  bloodGroup: optional,
  address: optional,
  city: optional,
  state: optional,
  pincode: optional,
  panNumber: PanSchema,
  apaarId: ApaarIdSchema,
  /** The school's own fields, as typed, by key. */
  extra: z.record(z.string(), z.unknown()).optional(),
});

type ImportRow = z.infer<typeof importStudentSchema> & {
  rowNumber: number;
  extraValues: ExtraValues;
};

export interface ImportResult {
  imported: number;
  skipped: number;
  failed: number;
  errors: string[];
}

export interface StudentsWithHistoryResult extends ImportResult {
  /** Students already at the school, kept for their fees. */
  existing: number;
  /** The classes and sections the file would add. */
  added: string[];
}

/** Thrown inside the import transaction to roll everything back. */
class ImportAbort extends Error {}

/** Thrown at the end of a trial run, which rolls back as a failed one does. */
class ImportTrialDone extends Error {
  constructor(readonly students: number) {
    super("Trial run finished");
  }
}

const sameName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, " ").toLowerCase() ===
  b.trim().replace(/\s+/g, " ").toLowerCase();

interface ImportOptions {
  /**
   * For a file that also holds fee history: a student already at the school
   * stays, so their fees can be added, which also lets a failed upload be
   * sent again. Any other problem stops the whole file rather than one row.
   */
  withHistory?: boolean;
  /** Does everything, then rolls it back: the file's check. */
  trial?: boolean;
}

/**
 * Imports students from a spreadsheet. Rows are checked one by one and every
 * rejected row is reported with its row number (D6); nothing is dropped
 * silently. All writes, including any classes and sections the sheet
 * introduces, happen in one transaction, so a failed import changes nothing.
 */
export async function bulkImportStudents(data: any[]): Promise<ImportResult> {
  const guard = await requirePermission("students", "manage");
  if ("error" in guard) {
    return {
      imported: 0,
      skipped: 0,
      failed: data?.length || 0,
      errors: [guard.error],
    };
  }
  const { imported, skipped, failed, errors } = await importStudentRows(
    guard,
    data,
  );
  return { imported, skipped, failed, errors };
}

/** Checks a file of students and fee history's students. Saves nothing. */
export async function checkStudentsWithHistory(
  data: any[],
): Promise<StudentsWithHistoryResult | { error: string }> {
  const admin = await requireSchoolAdmin();
  if (isError(admin)) return { error: admin.error };
  return importStudentRows(admin, data, { withHistory: true, trial: true });
}

/** Adds a checked file's students, all of them or none. */
export async function importStudentsWithHistory(
  data: any[],
): Promise<StudentsWithHistoryResult | { error: string }> {
  const admin = await requireSchoolAdmin();
  if (isError(admin)) return { error: admin.error };
  return importStudentRows(admin, data, { withHistory: true });
}

async function importStudentRows(
  guard: Exclude<
    Awaited<ReturnType<typeof requireSchoolAdmin>>,
    { error: string }
  >,
  data: any[],
  { withHistory = false, trial = false }: ImportOptions = {},
): Promise<StudentsWithHistoryResult> {
  const schoolId = guard.schoolId!;

  // 1. Validate each row's fields, the school's own ones too. A required
  //    field is only checked when the file has a column for it, so files
  //    made before it existed (or for fee history) still import.
  const rows: ImportRow[] = [];
  const errors: string[] = [];
  let failed = 0;
  const fileKeys = new Set(
    (Array.isArray(data) ? data : []).flatMap((r) =>
      r?.extra && typeof r.extra === "object" ? Object.keys(r.extra) : [],
    ),
  );
  const fields = (await loadStudentFields(schoolId)).map((f) => ({
    ...f,
    required: f.required && fileKeys.has(f.key),
  }));
  data.forEach((row, index) => {
    // The spreadsheet's own line number when the file sent it.
    const rowNumber =
      typeof row?.sheetRow === "number" ? row.sheetRow : index + 1;
    const parsed = importStudentSchema.safeParse(row);
    if (parsed.success) {
      const extra = applyExtraValues(fields, parsed.data.extra, null);
      if ("error" in extra) {
        failed++;
        errors.push(`Row ${rowNumber}: ${extra.error}`);
        return;
      }
      rows.push({ ...parsed.data, rowNumber, extraValues: extra.values });
    } else {
      failed++;
      errors.push(
        `Row ${rowNumber}: ${[
          ...new Set(parsed.error.errors.map((err) => err.message)),
        ].join("; ")}`,
      );
    }
  });

  if (rows.length === 0) {
    return {
      imported: 0,
      skipped: 0,
      failed,
      errors: [...errors, "No valid records to import"],
      existing: 0,
      added: [],
    };
  }

  // 2. Work out which classes the sheet needs. "5", "Class 5" and "Grade V"
  //    all match the same class, and a new class is created once.
  const existingClasses = await prisma.class.findMany({
    where: { schoolId },
    include: { sections: true },
  });
  const classById = new Map(existingClasses.map((c) => [c.id, c]));
  const classByKey = new Map(
    existingClasses.map((c) => [classMatchKey(c.name), c]),
  );
  const newClassNames = new Map<string, string>(); // key -> name as first written
  for (const row of rows) {
    if (classById.has(row.classId)) continue;
    const key = classMatchKey(row.classId);
    if (!classByKey.has(key) && !newClassNames.has(key)) {
      newClassNames.set(key, row.classId.trim().replace(/\s+/g, " "));
    }
  }
  if (newClassNames.size > 0) {
    const classLimit = await checkClassLimit(schoolId);
    if (classLimit.current + newClassNames.size > classLimit.max) {
      return {
        imported: 0,
        skipped: 0,
        failed: data.length,
        errors: [
          `Importing requires creating ${newClassNames.size} new classes, which exceeds your ${classLimit.plan} plan limit (${classLimit.current}/${classLimit.max} classes). Upgrade your plan to add more.`,
        ],
        existing: 0,
        added: [],
      };
    }
  }

  let skipped = 0;
  let existing = 0;
  const added = [...newClassNames.values()];

  try {
    const imported = await prisma.$transaction(
      async (tx) => {
        // 3. Create the classes and sections the sheet introduces
        for (const [key, name] of newClassNames) {
          const created = await tx.class.create({
            data: { schoolId, name, grade: displayOrderForClassName(name) },
            include: { sections: true },
          });
          classById.set(created.id, created);
          classByKey.set(key, created);
        }
        const resolved: (ImportRow & { classId: string; sectionId: string })[] =
          [];
        for (const row of rows) {
          const cls =
            classById.get(row.classId) ??
            classByKey.get(classMatchKey(row.classId))!;
          let section = cls.sections.find(
            (s) =>
              s.id === row.sectionId ||
              s.name.toLowerCase() === row.sectionId.trim().toLowerCase(),
          );
          if (!section) {
            section = await tx.section.create({
              data: { schoolId, classId: cls.id, name: row.sectionId.trim() },
            });
            cls.sections.push(section);
            if (!newClassNames.has(classMatchKey(cls.name))) {
              added.push(`${cls.name} ${section.name}`);
            }
          }
          resolved.push({ ...row, classId: cls.id, sectionId: section.id });
        }

        // 4. Check every row against the school's students and the rest of
        //    the file. Admission numbers are unique in the school; roll
        //    numbers only among active students of a section (D4).
        const school = await tx.school.findUniqueOrThrow({
          where: { id: schoolId },
          select: {
            admissionNumberPrefix: true,
            admissionNumberFormat: true,
            nextAdmissionNumber: true,
            subdomain: true,
          },
        });
        const { prefix, format } = admissionSettingsFor(school);
        const needGenerated = resolved.filter((r) => !r.admissionNumber).length;
        const candidates = admissionNumberCandidates(
          format,
          prefix,
          school.nextAdmissionNumber,
          needGenerated + 200,
        );
        const provided = resolved
          .map((r) => r.admissionNumber?.trim())
          .filter((n): n is string => !!n);
        const takenRows = await tx.student.findMany({
          where: {
            schoolId,
            admissionNumber: {
              in: [...provided, ...candidates.map((c) => c.admissionNumber)],
            },
          },
          select: { admissionNumber: true, name: true },
        });
        const takenAdmissions = new Map(
          takenRows.map((t) => [t.admissionNumber, t.name]),
        );

        const sectionIds = [...new Set(resolved.map((r) => r.sectionId))];
        const activeInSections = await tx.student.findMany({
          where: { schoolId, isActive: true, sectionId: { in: sectionIds } },
          select: { sectionId: true, rollNumber: true, name: true },
        });
        const rollHolders = new Map<string, string>(); // section|roll -> name
        const maxRoll = new Map<string, number>();
        const trackRoll = (sectionId: string, roll: string, name: string) => {
          rollHolders.set(`${sectionId}|${rollNumberKey(roll)}`, name);
          const n = Number.parseInt(roll, 10);
          if (!Number.isNaN(n) && n > (maxRoll.get(sectionId) ?? 0)) {
            maxRoll.set(sectionId, n);
          }
        };
        for (const s of activeInSections) {
          trackRoll(s.sectionId, s.rollNumber, s.name);
        }

        // A PAN or APAAR ID belongs to one student in the school.
        const fileIds = (key: "panNumber" | "apaarId") =>
          resolved.map((r) => r[key]).filter((v): v is string => !!v);
        const idHolders = await tx.student.findMany({
          where: {
            schoolId,
            OR: [
              { panNumber: { in: fileIds("panNumber") } },
              { apaarId: { in: fileIds("apaarId") } },
            ],
          },
          select: { panNumber: true, apaarId: true, name: true },
        });
        const panHolders = new Map(
          idHolders
            .filter((h) => h.panNumber)
            .map((h) => [h.panNumber!, h.name]),
        );
        const apaarHolders = new Map(
          idHolders.filter((h) => h.apaarId).map((h) => [h.apaarId!, h.name]),
        );

        const usedInFile = new Set<string>();
        let candidateIndex = 0;
        let lastSequenceUsed: number | null = null;
        const toImport: any[] = [];

        for (const row of resolved) {
          const dob = parseImportDate(row.dateOfBirth);
          if (dob.error) {
            failed++;
            errors.push(`Row ${row.rowNumber}: Date of birth ${dob.error}`);
            continue;
          }

          let admissionNumber = row.admissionNumber?.trim();
          if (admissionNumber) {
            const holder = takenAdmissions.get(admissionNumber);
            if (holder !== undefined && withHistory) {
              if (sameName(holder, row.name)) {
                existing++;
              } else {
                failed++;
                errors.push(
                  `Row ${row.rowNumber}: Admission number ${admissionNumber} already belongs to ${holder}.`,
                );
              }
              continue;
            }
            if (holder !== undefined) {
              skipped++;
              errors.push(
                `Row ${row.rowNumber}: Skipped, admission number ${admissionNumber} already exists.`,
              );
              continue;
            }
            if (usedInFile.has(admissionNumber)) {
              skipped++;
              errors.push(
                `Row ${row.rowNumber}: Skipped, admission number ${admissionNumber} appears more than once in the file.`,
              );
              continue;
            }
          }

          const idClash =
            (row.panNumber && panHolders.has(row.panNumber)
              ? `PAN ${row.panNumber} already belongs to ${panHolders.get(row.panNumber)}.`
              : null) ??
            (row.apaarId && apaarHolders.has(row.apaarId)
              ? `APAAR ID ${row.apaarId} already belongs to ${apaarHolders.get(row.apaarId)}.`
              : null);
          if (idClash) {
            failed++;
            errors.push(`Row ${row.rowNumber}: ${idClash}`);
            continue;
          }

          let rollNumber = row.rollNumber?.trim();
          if (rollNumber) {
            const holder = rollHolders.get(
              `${row.sectionId}|${rollNumberKey(rollNumber)}`,
            );
            if (holder) {
              skipped++;
              errors.push(
                `Row ${row.rowNumber}: Skipped, roll number ${rollNumber} is already used by ${holder} in this section.`,
              );
              continue;
            }
          } else {
            rollNumber = String((maxRoll.get(row.sectionId) ?? 0) + 1);
          }

          if (!admissionNumber) {
            while (
              candidateIndex < candidates.length &&
              (takenAdmissions.has(
                candidates[candidateIndex].admissionNumber,
              ) ||
                usedInFile.has(candidates[candidateIndex].admissionNumber))
            ) {
              candidateIndex++;
            }
            const next = candidates[candidateIndex++];
            if (!next) {
              throw new ImportAbort(
                "Couldn't generate enough admission numbers. Raise the next sequence number in admission settings.",
              );
            }
            admissionNumber = next.admissionNumber;
            lastSequenceUsed = next.sequence;
          }

          usedInFile.add(admissionNumber);
          trackRoll(row.sectionId, rollNumber, row.name);
          // Later rows of the file can't reuse this student's IDs.
          if (row.panNumber) panHolders.set(row.panNumber, row.name);
          if (row.apaarId) apaarHolders.set(row.apaarId, row.name);
          toImport.push({
            schoolId,
            classId: row.classId,
            sectionId: row.sectionId,
            name: row.name,
            parentName: row.parentName,
            parentPhone: String(row.parentPhone),
            admissionNumber,
            rollNumber,
            dateOfBirth: dob.date,
            gender: row.gender,
            parentEmail: row.parentEmail || null,
            bloodGroup: row.bloodGroup || null,
            address: row.address || null,
            city: row.city || null,
            state: row.state || null,
            pincode: row.pincode || null,
            panNumber: row.panNumber ?? null,
            apaarId: row.apaarId ?? null,
            extraFields: Object.keys(row.extraValues).length
              ? row.extraValues
              : undefined,
            isActive: true,
          });
        }

        if (withHistory && !trial && errors.length > 0) {
          throw new ImportAbort("Some rows need fixing, so nothing was saved.");
        }
        if (toImport.length === 0) {
          if (trial) throw new ImportTrialDone(0);
          return 0;
        }

        // 5. Plan limit, counted inside the transaction
        const plan = await tx.school.findUniqueOrThrow({
          where: { id: schoolId },
          select: { plan: true },
        });
        const { name: planName, limits } = getPlan(
          await getPlanCatalog(),
          plan.plan,
        );
        const activeStudents = await tx.student.count({
          where: { schoolId, isActive: true },
        });
        if (activeStudents + toImport.length > limits.maxStudents) {
          throw new ImportAbort(
            `Importing ${toImport.length} students would exceed your ${planName} plan limit (${activeStudents}/${limits.maxStudents} active students). Upgrade your plan to add more.`,
          );
        }

        if (trial) throw new ImportTrialDone(toImport.length);

        // No skipDuplicates: every row was checked, so a conflict here is a
        // real error and must fail the import rather than drop students.
        await tx.student.createMany({ data: toImport });
        if (lastSequenceUsed !== null) {
          await tx.school.updateMany({
            where: {
              id: schoolId,
              nextAdmissionNumber: { lte: lastSequenceUsed },
            },
            data: { nextAdmissionNumber: lastSequenceUsed + 1 },
          });
        }
        return toImport.length;
      },
      { maxWait: 10000, timeout: 60000 },
    );

    if (imported > 0) {
      await Promise.all([
        invalidateCache(`cache:${schoolId}:students:*`),
        invalidateCache(`cache:${schoolId}:classes:*`),
        invalidateCache(`cache:${schoolId}:dashboard`),
        invalidateCache(`cache:${schoolId}:analytics:overview`),
      ]);
      revalidatePath("/students");
      revalidatePath("/fees");
      revalidatePath("/dashboard");
      revalidatePath("/analytics");
      await logActivity(guard, {
        action: "students.import",
        module: "students",
        summary: `Imported ${imported} student${imported === 1 ? "" : "s"} from a spreadsheet${skipped ? ` (${skipped} skipped)` : ""}`,
        details: { imported, skipped, failed },
      });
    }

    return { imported, skipped, failed, errors, existing, added };
  } catch (error: any) {
    if (error instanceof ImportTrialDone) {
      const imported = error.students;
      return { imported, skipped, failed, errors, existing, added };
    }
    const message =
      error instanceof ImportAbort
        ? error.message
        : `Import failed and nothing was saved: ${actionErrorMessage(error, "an unexpected error")}`;
    return {
      imported: 0,
      skipped: 0,
      failed: data.length,
      errors: [...errors, message],
      existing: 0,
      added: [],
    };
  }
}
