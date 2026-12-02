"use client";

import Link from "next/link";
import { FormField, inputCls, selectCls } from "@/components/ui/form-field";
import {
  inputValue,
  isSensitiveField,
  parseFieldValue,
  type StudentFieldDef,
} from "@/lib/students/extra-fields";

/** What the form holds for the school's fields: text per key, and cleared sensitive ones. */
export interface ExtraFormState {
  values: Record<string, string>;
  /** Sensitive fields to clear on save (their value is never in the form). */
  cleared: Record<string, boolean>;
}

/** The form's starting state from a student's (masked) values. */
export function extraFormState(
  fields: StudentFieldDef[],
  stored: Record<string, unknown> | null | undefined,
): ExtraFormState {
  const values: Record<string, string> = {};
  for (const f of fields) {
    values[f.key] = isSensitiveField(f.key)
      ? ""
      : inputValue(f, stored?.[f.key]);
  }
  return { values, cleared: {} };
}

/**
 * Checks the form and turns it into what the server takes, or the problem
 * with each field. A sensitive field left blank keeps its saved value.
 */
export function extraFormPayload(
  fields: StudentFieldDef[],
  state: ExtraFormState,
  stored: Record<string, unknown> | null | undefined,
): { payload: Record<string, unknown> } | { errors: Record<string, string> } {
  const payload: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const raw = state.values[f.key] ?? "";
    const sensitive = isSensitiveField(f.key);
    if (sensitive && state.cleared[f.key] && !raw.trim()) {
      if (f.required) errors[f.key] = `${f.label} is required`;
      else payload[f.key] = null;
      continue;
    }
    if (sensitive && !raw.trim()) {
      if (f.required && !stored?.[f.key])
        errors[f.key] = `${f.label} is required`;
      continue;
    }
    const parsed = parseFieldValue(f, raw);
    if (!parsed.ok) errors[f.key] = parsed.error;
    else if (f.required && parsed.value === null)
      errors[f.key] = `${f.label} is required`;
    else payload[f.key] = raw;
  }
  return Object.keys(errors).length ? { errors } : { payload };
}

/** The school's own fields in the student form. */
export function ExtraFieldsSection({
  fields,
  state,
  onChange,
  errors,
  stored,
  canManageFields,
}: Readonly<{
  fields: StudentFieldDef[];
  state: ExtraFormState;
  onChange: (next: ExtraFormState) => void;
  errors: Record<string, string>;
  /** The student's saved values, masked where sensitive. */
  stored?: Record<string, unknown> | null;
  canManageFields?: boolean;
}>) {
  if (fields.length === 0) {
    return canManageFields ? (
      <p className="text-xs text-muted-foreground">
        Need more details, like religion, house or Aadhaar?{" "}
        <Link
          href="/settings/student-fields"
          className="font-medium text-violet-600 hover:underline dark:text-violet-400"
        >
          Add student fields
        </Link>
      </p>
    ) : null;
  }

  const set = (key: string, value: string) =>
    onChange({ ...state, values: { ...state.values, [key]: value } });

  return (
    <fieldset className="space-y-3 border-t pt-4">
      <legend className="flex w-full items-center justify-between text-sm font-semibold">
        More details
        {canManageFields && (
          <Link
            href="/settings/student-fields"
            className="text-xs font-medium text-violet-600 hover:underline dark:text-violet-400"
          >
            Change fields
          </Link>
        )}
      </legend>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {fields.map((f) => {
          const id = `extra-${f.key}`;
          const value = state.values[f.key] ?? "";
          const saved = stored?.[f.key];
          // A sensitive value comes masked, e.g. "XXXX XXXX 1234".
          const masked =
            isSensitiveField(f.key) && typeof saved === "string" && saved
              ? saved
              : undefined;
          return (
            <FormField
              key={f.key}
              label={f.label}
              htmlFor={id}
              required={f.required}
              error={errors[f.key]}
            >
              {f.type === "SELECT" ? (
                <select
                  id={id}
                  value={value}
                  onChange={(e) => set(f.key, e.target.value)}
                  className={selectCls}
                >
                  <option value="">Not set</option>
                  {/* A saved value no longer in the list stays choosable. */}
                  {value && !f.options.includes(value) && (
                    <option value={value}>{value}</option>
                  )}
                  {f.options.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              ) : f.type === "YES_NO" ? (
                <select
                  id={id}
                  value={value}
                  onChange={(e) => set(f.key, e.target.value)}
                  className={selectCls}
                >
                  <option value="">Not set</option>
                  <option value="Yes">Yes</option>
                  <option value="No">No</option>
                </select>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    id={id}
                    type={f.type === "DATE" ? "date" : "text"}
                    inputMode={
                      f.type === "NUMBER" || f.key === "aadhaar"
                        ? "numeric"
                        : undefined
                    }
                    value={value}
                    onChange={(e) => set(f.key, e.target.value)}
                    placeholder={
                      masked && !state.cleared[f.key]
                        ? `${masked} (type to replace)`
                        : f.key === "aadhaar"
                          ? "12-digit Aadhaar number"
                          : undefined
                    }
                    autoComplete="off"
                    className={inputCls}
                  />
                  {masked && !state.cleared[f.key] && (
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          values: { ...state.values, [f.key]: "" },
                          cleared: { ...state.cleared, [f.key]: true },
                        })
                      }
                      className="h-9 shrink-0 rounded-lg border px-3 text-xs font-medium hover:bg-muted"
                    >
                      Remove
                    </button>
                  )}
                </div>
              )}
            </FormField>
          );
        })}
      </div>
    </fieldset>
  );
}
