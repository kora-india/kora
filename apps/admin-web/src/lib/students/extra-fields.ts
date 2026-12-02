/**
 * A school's own student fields: the ready-made field library a school
 * switches fields on from, and the fields it makes itself. How values are
 * checked, stored and shown. Shared by the browser and the server; pure.
 *
 * Values live in Student.extraFields as { [key]: value }: text, numbers,
 * dates as "YYYY-MM-DD", true/false for yes/no, and a sensitive value
 * (Aadhaar) as { enc, last4 }, encrypted on the server.
 */

import { isAadhaar } from "@/lib/employee-details";

export type FieldType = "TEXT" | "NUMBER" | "DATE" | "SELECT" | "YES_NO";

export const FIELD_TYPES: { value: FieldType; label: string; hint: string }[] =
  [
    { value: "TEXT", label: "Text", hint: "Words or codes, like a TC number" },
    { value: "NUMBER", label: "Number", hint: "Like family income or height" },
    { value: "DATE", label: "Date", hint: "Shown as DD/MM/YYYY" },
    {
      value: "SELECT",
      label: "Choice from a list",
      hint: "Like House: Red, Blue, Green",
    },
    { value: "YES_NO", label: "Yes or no", hint: "Like BPL card holder" },
  ];

export const isFieldType = (v: unknown): v is FieldType =>
  FIELD_TYPES.some((t) => t.value === v);

/** A field as the school has it. */
export interface StudentFieldDef {
  key: string;
  label: string;
  type: FieldType;
  options: string[];
  required: boolean;
  showInList: boolean;
}

export interface LibraryField {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  group: "Government records (UDISE+)" | "Family" | "Admission" | "Health";
  description?: string;
  /** Stored encrypted and shown masked. */
  sensitive?: boolean;
  /** A school may change the list (House colours vary); fixed otherwise. */
  optionsEditable?: boolean;
}

/** Fields most Indian schools keep, much of it what UDISE+ asks for. */
export const FIELD_LIBRARY: LibraryField[] = [
  {
    key: "aadhaar",
    label: "Aadhaar number",
    type: "TEXT",
    group: "Government records (UDISE+)",
    description: "Kept encrypted and shown as XXXX XXXX 1234",
    sensitive: true,
  },
  {
    key: "social_category",
    label: "Social category",
    type: "SELECT",
    options: ["General", "SC", "ST", "OBC"],
    group: "Government records (UDISE+)",
  },
  {
    key: "religion",
    label: "Religion",
    type: "SELECT",
    options: [
      "Hindu",
      "Muslim",
      "Christian",
      "Sikh",
      "Buddhist",
      "Parsi",
      "Jain",
      "Other",
    ],
    group: "Government records (UDISE+)",
  },
  {
    key: "minority",
    label: "Minority group",
    type: "YES_NO",
    group: "Government records (UDISE+)",
  },
  {
    key: "bpl",
    label: "Below poverty line (BPL)",
    type: "YES_NO",
    group: "Government records (UDISE+)",
  },
  {
    key: "ews",
    label: "EWS / disadvantaged group (RTE)",
    type: "YES_NO",
    group: "Government records (UDISE+)",
  },
  {
    key: "cwsn",
    label: "Child with special needs (CWSN)",
    type: "YES_NO",
    group: "Government records (UDISE+)",
  },
  {
    key: "mother_tongue",
    label: "Mother tongue",
    type: "TEXT",
    group: "Government records (UDISE+)",
  },
  { key: "father_name", label: "Father's name", type: "TEXT", group: "Family" },
  {
    key: "father_occupation",
    label: "Father's occupation",
    type: "TEXT",
    group: "Family",
  },
  {
    key: "father_phone",
    label: "Father's phone",
    type: "TEXT",
    group: "Family",
  },
  { key: "mother_name", label: "Mother's name", type: "TEXT", group: "Family" },
  {
    key: "mother_occupation",
    label: "Mother's occupation",
    type: "TEXT",
    group: "Family",
  },
  {
    key: "mother_phone",
    label: "Mother's phone",
    type: "TEXT",
    group: "Family",
  },
  {
    key: "family_income",
    label: "Family annual income (₹)",
    type: "NUMBER",
    group: "Family",
  },
  {
    key: "admission_date",
    label: "Admission date",
    type: "DATE",
    group: "Admission",
  },
  {
    key: "previous_school",
    label: "Previous school",
    type: "TEXT",
    group: "Admission",
  },
  {
    key: "tc_number",
    label: "Transfer certificate (TC) number",
    type: "TEXT",
    group: "Admission",
  },
  {
    key: "house",
    label: "House",
    type: "SELECT",
    options: ["Red", "Blue", "Green", "Yellow"],
    group: "Admission",
    optionsEditable: true,
  },
  {
    key: "medical_conditions",
    label: "Medical conditions or allergies",
    type: "TEXT",
    group: "Health",
  },
  {
    key: "emergency_phone",
    label: "Emergency contact phone",
    type: "TEXT",
    group: "Health",
  },
];

export const libraryField = (key: string) =>
  FIELD_LIBRARY.find((f) => f.key === key);
export const isSensitiveField = (key: string) =>
  Boolean(libraryField(key)?.sensitive);

/** At most this many fields a school makes itself, so forms stay usable. */
export const MAX_CUSTOM_FIELDS = 30;
export const MAX_OPTIONS = 50;
export const MAX_TEXT = 200;

/** A key for a school's own field, stable when the label changes: "c_house_k3f9". */
export function customFieldKey(label: string, random = Math.random) {
  const slug =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 24) || "field";
  return `c_${slug}_${Math.floor(random() * 36 ** 4)
    .toString(36)
    .padStart(4, "0")}`;
}

/** Options as typed, one per line or comma: trimmed, blanks and repeats dropped. */
export function cleanOptions(raw: string | string[]) {
  const list = Array.isArray(raw) ? raw : raw.split(/[\n,]/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const o of list.map((x) => x.trim().replace(/\s+/g, " "))) {
    if (!o || seen.has(o.toLowerCase())) continue;
    seen.add(o.toLowerCase());
    out.push(o.slice(0, 60));
  }
  return out;
}

// --- Values ----------------------------------------------------------------

export type StoredValue =
  | string
  | number
  | boolean
  | { enc: string; last4: string };
export type ExtraValues = Record<string, StoredValue>;

const YES = new Set(["yes", "y", "true", "1", "haan", "ha", "हाँ", "हां"]);
const NO = new Set(["no", "n", "false", "0", "nahi", "nahin", "नहीं"]);

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-04-01" from "01/04/2026", "2026-04-01" or an Excel date number. */
export function parseFieldDate(raw: string): string | null {
  const v = raw.trim();
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(T.*)?$/.exec(v);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (dmy) [y, m, d] = [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])];
  else if (/^\d{4,5}(\.\d+)?$/.test(v)) {
    // Excel counts days from 30 Dec 1899.
    const date = new Date(
      Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 86_400_000,
    );
    [y, m, d] = [
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate(),
    ];
  } else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    y < 1900 ||
    y > 2100 ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  )
    return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

export type ParsedValue =
  | { ok: true; value: string | number | boolean | null }
  | { ok: false; error: string };

/**
 * A value typed in a form or read from a spreadsheet, checked and cleaned for
 * its field: null for blank. A sensitive value comes back as plain text; the
 * server encrypts it.
 */
export function parseFieldValue(
  field: StudentFieldDef,
  raw: unknown,
): ParsedValue {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw === "boolean" && field.type === "YES_NO")
    return { ok: true, value: raw };
  if (typeof raw === "number" && field.type === "NUMBER") {
    return Number.isFinite(raw)
      ? { ok: true, value: raw }
      : { ok: false, error: `${field.label} must be a number` };
  }
  const text = String(raw).trim();
  if (text === "") return { ok: true, value: null };

  switch (field.type) {
    case "NUMBER": {
      const n = Number(text.replace(/[,₹\s]/g, ""));
      return Number.isFinite(n)
        ? { ok: true, value: n }
        : { ok: false, error: `${field.label} must be a number` };
    }
    case "DATE": {
      const date = parseFieldDate(text);
      return date
        ? { ok: true, value: date }
        : {
            ok: false,
            error: `${field.label} "${text}" isn't a date (use DD/MM/YYYY)`,
          };
    }
    case "SELECT": {
      const match = field.options.find(
        (o) => o.toLowerCase() === text.toLowerCase(),
      );
      return match
        ? { ok: true, value: match }
        : {
            ok: false,
            error: `${field.label} must be one of: ${field.options.join(", ")}`,
          };
    }
    case "YES_NO": {
      const t = text.toLowerCase();
      if (YES.has(t)) return { ok: true, value: true };
      if (NO.has(t)) return { ok: true, value: false };
      return { ok: false, error: `${field.label} must be Yes or No` };
    }
    default: {
      if (field.key === "aadhaar") {
        const digits = text.replace(/[\s-]/g, "");
        return isAadhaar(digits)
          ? { ok: true, value: digits }
          : {
              ok: false,
              error: "That isn't a valid Aadhaar number. Check the 12 digits.",
            };
      }
      return text.length > MAX_TEXT
        ? {
            ok: false,
            error: `${field.label} must be at most ${MAX_TEXT} characters`,
          }
        : { ok: true, value: text };
    }
  }
}

/** How a stored value reads: "Yes", "01/04/2026", "XXXX XXXX 1234", "₹2,40,000". */
export function formatFieldValue(
  field: Pick<StudentFieldDef, "type" | "key">,
  value: unknown,
): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "object" && value && "last4" in value) {
    return `XXXX XXXX ${(value as { last4: string }).last4}`;
  }
  switch (field.type) {
    case "YES_NO":
      return value === true ? "Yes" : value === false ? "No" : String(value);
    case "DATE": {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
      return m ? `${m[3]}/${m[2]}/${m[1]}` : String(value);
    }
    case "NUMBER":
      return typeof value === "number"
        ? value.toLocaleString("en-IN")
        : String(value);
    default:
      return String(value);
  }
}

/** What a form shows in the box: the value as typed, "" for a masked one. */
export function inputValue(field: StudentFieldDef, value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return "";
  if (field.type === "YES_NO")
    return value === true ? "Yes" : value === false ? "No" : "";
  if (field.type === "DATE") return String(value).slice(0, 10);
  return String(value);
}

/**
 * Values safe to send to the browser: sensitive ones only as their masked
 * text, with the encrypted part left out.
 */
export function publicExtraValues(
  raw: unknown,
): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value && typeof value === "object") {
      const last4 = (value as { last4?: unknown }).last4;
      if (typeof last4 === "string") out[key] = `XXXX XXXX ${last4}`;
    } else if (["string", "number", "boolean"].includes(typeof value)) {
      out[key] = value as string | number | boolean;
    }
  }
  return out;
}

/**
 * The type a spreadsheet column looks like, for making a field from it:
 * a short list of repeating values is a choice, yes/no answers are yes/no,
 * dates and numbers are themselves; anything else is text.
 */
export function guessFieldFromColumn(values: unknown[]): {
  type: FieldType;
  options: string[];
} {
  const cells = values
    .map((v) => (v === null || v === undefined ? "" : String(v).trim()))
    .filter(Boolean);
  if (cells.length === 0) return { type: "TEXT", options: [] };
  const most = (test: (v: string) => boolean) =>
    cells.filter(test).length >= cells.length * 0.9;
  const lower = cells.map((c) => c.toLowerCase());
  if (lower.every((c) => YES.has(c) || NO.has(c)))
    return { type: "YES_NO", options: [] };
  if (
    most(
      (c) =>
        /^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/.test(c) ||
        /^\d{4}-\d{1,2}-\d{1,2}$/.test(c),
    )
  ) {
    return { type: "DATE", options: [] };
  }
  const distinct = cleanOptions(cells);
  // A list: a few values that repeat. A short column counts once anything
  // repeats; a long one needs each value about twice on average.
  const repeats =
    cells.length >= distinct.length * 2 ||
    (distinct.length < cells.length && distinct.length <= 5);
  if (
    distinct.length <= 15 &&
    repeats &&
    distinct.every((d) => d.length <= 30)
  ) {
    return {
      type: "SELECT",
      options: distinct.sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true }),
      ),
    };
  }
  // Long digit strings (phones, IDs) stay text so leading zeros survive.
  if (
    most(
      (c) => /^-?[\d,]+(\.\d+)?$/.test(c) && c.replace(/\D/g, "").length <= 9,
    )
  ) {
    return { type: "NUMBER", options: [] };
  }
  return { type: "TEXT", options: [] };
}

/** The field a spreadsheet header names, by label or key, ignoring case and punctuation. */
export function fieldForHeader(header: string, fields: StudentFieldDef[]) {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const h = norm(header);
  if (!h) return null;
  return fields.find((f) => norm(f.label) === h || norm(f.key) === h) ?? null;
}
