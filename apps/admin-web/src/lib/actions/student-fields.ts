"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@schoolos/db";
import { isError, requireSchoolAdmin } from "@/lib/auth-guard";
import { invalidateCache } from "@/lib/redis";
import { actionErrorMessage } from "@/lib/action-errors";
import { logActivity } from "@/lib/activity";
import { IMPORT_FIELD_LABELS } from "@/lib/student-import-helpers";
import {
  cleanOptions,
  customFieldKey,
  libraryField,
  MAX_CUSTOM_FIELDS,
  MAX_OPTIONS,
  type FieldType,
} from "@/lib/students/extra-fields";
import { loadStudentFields } from "@/lib/students/extra-fields-server";

/**
 * Each school's own student fields: switched on from the field library or
 * made by the school, then used by the student form, list, template and
 * import without any change to the app.
 */

async function admin() {
  const access = await requireSchoolAdmin();
  return isError(access) ? null : access;
}

async function refresh(schoolId: string) {
  await invalidateCache(`cache:${schoolId}:students:*`);
  revalidatePath("/students");
  revalidatePath("/settings/student-fields");
}

/** Names already taken: the built-in fields, and the school's other fields. */
async function labelProblem(
  schoolId: string,
  label: string,
  exceptId?: string,
) {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const wanted = norm(label);
  const builtIn = [
    ...Object.values(IMPORT_FIELD_LABELS),
    "Name",
    "Gender",
    "Phone",
    "Email",
  ];
  if (builtIn.some((b) => norm(b) === wanted)) {
    return `"${label}" is already a built-in student field`;
  }
  const all = await prisma.studentField.findMany({
    where: {
      schoolId,
      archivedAt: null,
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { label: true },
  });
  const same = all.find((f) => norm(f.label) === wanted);
  return same ? `There's already a field called "${same.label}"` : null;
}

const labelSchema = z
  .string()
  .trim()
  .min(1, "Give the field a name")
  .max(60, "Keep the name under 60 characters");

const optionsFor = (type: FieldType, raw: string[] | undefined) => {
  if (type !== "SELECT") return { options: [] as string[] };
  const options = cleanOptions(raw ?? []);
  if (options.length < 2) return { error: "Add at least two choices" };
  if (options.length > MAX_OPTIONS)
    return { error: `Keep it to ${MAX_OPTIONS} choices` };
  return { options };
};

async function nextPosition(schoolId: string) {
  const last = await prisma.studentField.findFirst({
    where: { schoolId },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  return (last?.position ?? 0) + 1;
}

export async function getStudentFieldSettings() {
  const user = await admin();
  if (!user) return { error: "Unauthorized" };
  return {
    fields: await loadStudentFields(user.schoolId, { includeArchived: true }),
  };
}

/** Switches on a field from the library (or back on, values intact). */
export async function enableLibraryField(key: string) {
  const user = await admin();
  if (!user) return { error: "Unauthorized" };
  const lib = libraryField(key);
  if (!lib) return { error: "That field isn't in the library" };

  try {
    const existing = await prisma.studentField.findUnique({
      where: { schoolId_key: { schoolId: user.schoolId, key } },
    });
    if (existing) {
      await prisma.studentField.update({
        where: { id: existing.id },
        data: { archivedAt: null },
      });
    } else {
      await prisma.studentField.create({
        data: {
          schoolId: user.schoolId,
          key,
          label: lib.label,
          type: lib.type,
          options: lib.options ?? [],
          position: await nextPosition(user.schoolId),
        },
      });
    }
    await refresh(user.schoolId);
    await logActivity(user, {
      action: "student_field.enable",
      module: "students",
      summary: `Turned on the student field ${lib.label}`,
    });
    return { success: true as const };
  } catch (e: any) {
    return { error: actionErrorMessage(e) };
  }
}

const CustomFieldSchema = z.object({
  label: labelSchema,
  type: z.enum(["TEXT", "NUMBER", "DATE", "SELECT", "YES_NO"]),
  options: z.array(z.string()).max(200).optional(),
  required: z.boolean().default(false),
  showInList: z.boolean().default(false),
});

/** Makes a field of the school's own. */
export async function createStudentField(input: unknown) {
  const user = await admin();
  if (!user) return { error: "Unauthorized" };
  const parsed = CustomFieldSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Invalid field" };
  }
  const { label, type, required, showInList } = parsed.data;
  const opts = optionsFor(type, parsed.data.options);
  if ("error" in opts) return { error: opts.error };

  try {
    const own = await prisma.studentField.count({
      where: {
        schoolId: user.schoolId,
        archivedAt: null,
        key: { startsWith: "c_" },
      },
    });
    if (own >= MAX_CUSTOM_FIELDS) {
      return {
        error: `You can have up to ${MAX_CUSTOM_FIELDS} fields of your own. Turn one off to add another.`,
      };
    }
    const problem = await labelProblem(user.schoolId, label);
    if (problem) return { error: problem };

    const field = await prisma.studentField.create({
      data: {
        schoolId: user.schoolId,
        key: customFieldKey(label),
        label,
        type,
        options: opts.options,
        required,
        showInList,
        position: await nextPosition(user.schoolId),
      },
    });
    await refresh(user.schoolId);
    await logActivity(user, {
      action: "student_field.create",
      module: "students",
      summary: `Added the student field ${label}`,
    });
    return {
      success: true as const,
      field: {
        key: field.key,
        label: field.label,
        type,
        options: field.options,
        required: field.required,
        showInList: field.showInList,
      },
    };
  } catch (e: any) {
    return { error: actionErrorMessage(e) };
  }
}

const UpdateSchema = z.object({
  label: labelSchema,
  options: z.array(z.string()).max(200).optional(),
  required: z.boolean(),
  showInList: z.boolean(),
});

/**
 * Renames a field or changes its choices, whether it's needed and whether
 * the student list shows it. Its type stays, so stored values stay valid; a
 * library field keeps its fixed list.
 */
export async function updateStudentField(id: string, input: unknown) {
  const user = await admin();
  if (!user) return { error: "Unauthorized" };
  const parsed = UpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Invalid field" };
  }

  try {
    const field = await prisma.studentField.findFirst({
      where: { id, schoolId: user.schoolId },
    });
    if (!field) return { error: "Field not found in your school" };
    const lib = libraryField(field.key);
    const type = field.type as FieldType;
    let options = field.options;
    if (
      type === "SELECT" &&
      parsed.data.options &&
      (!lib || lib.optionsEditable)
    ) {
      const opts = optionsFor(type, parsed.data.options);
      if ("error" in opts) return { error: opts.error };
      options = opts.options;
    }
    const problem = await labelProblem(
      user.schoolId,
      parsed.data.label,
      field.id,
    );
    if (problem) return { error: problem };

    await prisma.studentField.update({
      where: { id: field.id },
      data: {
        label: parsed.data.label,
        options,
        required: parsed.data.required,
        showInList: parsed.data.showInList,
      },
    });
    await refresh(user.schoolId);
    await logActivity(user, {
      action: "student_field.update",
      module: "students",
      summary:
        field.label === parsed.data.label
          ? `Edited the student field ${field.label}`
          : `Renamed the student field ${field.label} to ${parsed.data.label}`,
    });
    return { success: true as const };
  } catch (e: any) {
    return { error: actionErrorMessage(e) };
  }
}

/** Turns a field off (hidden everywhere, values kept) or back on. */
export async function setStudentFieldActive(id: string, active: boolean) {
  const user = await admin();
  if (!user) return { error: "Unauthorized" };
  if (typeof active !== "boolean") return { error: "Invalid request" };

  try {
    const field = await prisma.studentField.findFirst({
      where: { id, schoolId: user.schoolId },
    });
    if (!field) return { error: "Field not found in your school" };
    if (active && field.key.startsWith("c_")) {
      const own = await prisma.studentField.count({
        where: {
          schoolId: user.schoolId,
          archivedAt: null,
          key: { startsWith: "c_" },
        },
      });
      if (own >= MAX_CUSTOM_FIELDS) {
        return {
          error: `You can have up to ${MAX_CUSTOM_FIELDS} fields of your own. Turn one off first.`,
        };
      }
      const problem = await labelProblem(user.schoolId, field.label, field.id);
      if (problem) return { error: problem };
    }
    await prisma.studentField.update({
      where: { id: field.id },
      data: { archivedAt: active ? null : new Date() },
    });
    await refresh(user.schoolId);
    await logActivity(user, {
      action: active ? "student_field.enable" : "student_field.disable",
      module: "students",
      summary: `Turned ${active ? "on" : "off"} the student field ${field.label}`,
    });
    return { success: true as const };
  } catch (e: any) {
    return { error: actionErrorMessage(e) };
  }
}

/** Moves a field one place up or down in the form and list. */
export async function moveStudentField(id: string, direction: "up" | "down") {
  const user = await admin();
  if (!user) return { error: "Unauthorized" };
  if (direction !== "up" && direction !== "down")
    return { error: "Invalid request" };

  try {
    const fields = await loadStudentFields(user.schoolId);
    const at = fields.findIndex((f) => f.id === id);
    if (at === -1) return { error: "Field not found in your school" };
    const to = direction === "up" ? at - 1 : at + 1;
    if (to < 0 || to >= fields.length) return { success: true as const };
    const order = [...fields];
    [order[at], order[to]] = [order[to], order[at]];
    await prisma.$transaction(
      order.map((f, i) =>
        prisma.studentField.update({
          where: { id: f.id },
          data: { position: i + 1 },
        }),
      ),
    );
    await refresh(user.schoolId);
    return { success: true as const };
  } catch (e: any) {
    return { error: actionErrorMessage(e) };
  }
}
