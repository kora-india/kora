import "server-only";
import { prisma } from "@schoolos/db";
import { encryptField } from "@/lib/field-crypto";
import {
  isFieldType,
  isSensitiveField,
  parseFieldValue,
  type ExtraValues,
  type StoredValue,
  type StudentFieldDef,
} from "@/lib/students/extra-fields";

/** A school's fields in order; switched-off ones only when asked. */
export async function loadStudentFields(
  schoolId: string,
  { includeArchived = false } = {},
) {
  const rows = await prisma.studentField.findMany({
    where: { schoolId, ...(includeArchived ? {} : { archivedAt: null }) },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  return rows.map((r) => ({
    id: r.id,
    key: r.key,
    label: r.label,
    type: isFieldType(r.type) ? r.type : "TEXT",
    options: r.options,
    required: r.required,
    showInList: r.showInList,
    archived: r.archivedAt !== null,
  }));
}

export type LoadedField = Awaited<ReturnType<typeof loadStudentFields>>[number];

const asRecord = (v: unknown): Record<string, StoredValue> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, StoredValue>)
    : {};

/**
 * A student's stored values after applying `input` from a form or a
 * spreadsheet row:
 *
 * - a field left out of `input` keeps its value (and so does every value of
 *   a switched-off field);
 * - null or blank clears it, except a sensitive field, where blank keeps it
 *   (the form shows it masked) and only null clears it;
 * - a required field must end up with a value.
 *
 * Sensitive values are encrypted, keeping the last four digits to show.
 */
export function applyExtraValues(
  fields: StudentFieldDef[],
  input: Record<string, unknown> | undefined,
  existing: unknown,
): { values: ExtraValues } | { error: string } {
  const values: ExtraValues = { ...asRecord(existing) };
  const given = input ?? {};
  for (const field of fields) {
    if (!(field.key in given)) continue;
    const raw = given[field.key];
    const sensitive = isSensitiveField(field.key);
    if (sensitive && raw !== null && String(raw ?? "").trim() === "") continue;
    const parsed = parseFieldValue(field, raw);
    if (!parsed.ok) return { error: parsed.error };
    if (parsed.value === null) {
      delete values[field.key];
    } else if (sensitive) {
      const plain = String(parsed.value);
      try {
        values[field.key] = {
          enc: encryptField(plain),
          last4: plain.slice(-4),
        };
      } catch {
        return {
          error: `${field.label} can't be saved: encryption isn't set up on this server`,
        };
      }
    } else {
      values[field.key] = parsed.value;
    }
  }
  const missing = fields.find((f) => f.required && values[f.key] === undefined);
  if (missing) return { error: `${missing.label} is required` };
  return { values };
}

/** The keys whose values differ, for the activity log (never the values). */
export function changedKeys(before: unknown, after: ExtraValues) {
  const a = asRecord(before);
  const keys = new Set([...Object.keys(a), ...Object.keys(after)]);
  return [...keys].filter(
    (k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(after[k] ?? null),
  );
}
