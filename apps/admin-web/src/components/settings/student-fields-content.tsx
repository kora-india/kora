"use client";

import { useConfirmAction } from "@/components/ui/confirm-provider";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  ListChecks,
  Loader2,
  Lock,
  Pencil,
  Plus,
} from "lucide-react";
import { cn } from "@schoolos/utils";
import { Dialog } from "@/components/ui/dialog";
import {
  FormField,
  inputCls,
  selectCls,
  textareaCls,
} from "@/components/ui/form-field";
import {
  createStudentField,
  enableLibraryField,
  moveStudentField,
  setStudentFieldActive,
  updateStudentField,
} from "@/lib/actions/student-fields";
import {
  FIELD_LIBRARY,
  FIELD_TYPES,
  MAX_CUSTOM_FIELDS,
  isSensitiveField,
  libraryField,
  type FieldType,
} from "@/lib/students/extra-fields";

export interface FieldRow {
  id: string;
  key: string;
  label: string;
  type: FieldType;
  options: string[];
  required: boolean;
  showInList: boolean;
  archived: boolean;
}

const typeLabel = (t: string) =>
  FIELD_TYPES.find((f) => f.value === t)?.label ?? t;

function Switch({
  checked,
  onChange,
  disabled,
  label,
}: Readonly<{
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}>) {
  return (
    <label className="relative inline-flex shrink-0 cursor-pointer items-center">
      <input
        type="checkbox"
        className="peer sr-only"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="h-6 w-11 rounded-full bg-muted-foreground/30 transition-colors after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all peer-checked:bg-violet-600 peer-checked:after:translate-x-full peer-focus-visible:ring-2 peer-focus-visible:ring-violet-500 peer-disabled:opacity-50" />
    </label>
  );
}

/**
 * Settings → Student fields: the extra details a school keeps for each
 * student, from the library or its own.
 */
export function StudentFieldsContent({
  fields,
}: Readonly<{ fields: FieldRow[] }>) {
  const [busy, setBusy] = useState<string | null>(null);
  const confirm = useConfirmAction();
  const askTurnOff = (label: string) =>
    confirm({
      title: `Turn off ${label}?`,
      description:
        "It's hidden from the student form, record, list, template and imports. What's saved is kept, so you can turn it back on.",
      confirmLabel: "Turn off",
    });
  const [dialog, setDialog] = useState<{
    open: boolean;
    field: FieldRow | null;
  }>({
    open: false,
    field: null,
  });

  const active = fields.filter((f) => !f.archived);
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const ownCount = active.filter((f) => f.key.startsWith("c_")).length;
  const offOwn = fields.filter((f) => f.archived && f.key.startsWith("c_"));
  const groups = [...new Set(FIELD_LIBRARY.map((f) => f.group))];

  const run = async (
    id: string,
    action: () => Promise<{ error?: string }>,
    done?: string,
  ) => {
    setBusy(id);
    try {
      const res = await action();
      if (res.error) toast.error(res.error);
      else if (done) toast.success(done);
    } catch {
      toast.error("Something went wrong. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const toggleLibrary = async (key: string, on: boolean) => {
    const existing = byKey.get(key);
    const label = existing?.label ?? libraryField(key)?.label ?? key;
    if (!on && !(await askTurnOff(label))) return;
    return run(
      key,
      () =>
        on
          ? enableLibraryField(key)
          : existing
            ? setStudentFieldActive(existing.id, false)
            : Promise.resolve({}),
      on
        ? `${label} turned on`
        : `${label} turned off. Values already saved are kept.`,
    );
  };

  return (
    <div className="max-w-4xl space-y-6">
      <section className="rounded-2xl border bg-card p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-violet-50 p-2.5 text-violet-600 dark:bg-violet-950/40 dark:text-violet-400">
              <ListChecks className="h-5 w-5" aria-hidden />
            </div>
            <div>
              <h2 className="font-semibold">Your student fields</h2>
              <p className="text-sm text-muted-foreground">
                Extra details your school keeps for each student. They show in
                the student form and record, the Excel template and imports.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDialog({ open: true, field: null })}
            disabled={ownCount >= MAX_CUSTOM_FIELDS}
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" aria-hidden />
            Add your own field
          </button>
        </div>

        {active.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            No extra fields yet. Turn some on from the library below, or add
            your own.
          </p>
        ) : (
          <ul className="divide-y rounded-xl border">
            {active.map((f, i) => (
              <li
                key={f.id}
                className="flex flex-wrap items-center gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{f.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {typeLabel(f.type)}
                    {f.type === "SELECT" && `: ${f.options.join(", ")}`}
                    {f.required && " · Required"}
                    {f.showInList && " · Shown in student list"}
                    {isSensitiveField(f.key) && " · Kept encrypted"}
                    {libraryField(f.key) && " · From the library"}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Move ${f.label} up`}
                    disabled={i === 0 || busy !== null}
                    onClick={() =>
                      run(f.id, () => moveStudentField(f.id, "up"))
                    }
                    className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${f.label} down`}
                    disabled={i === active.length - 1 || busy !== null}
                    onClick={() =>
                      run(f.id, () => moveStudentField(f.id, "down"))
                    }
                    className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Edit ${f.label}`}
                    onClick={() => setDialog({ open: true, field: f })}
                    className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={async () => {
                      if (!(await askTurnOff(f.label))) return;
                      await run(
                        f.id,
                        () => setStudentFieldActive(f.id, false),
                        `${f.label} turned off. Values already saved are kept.`,
                      );
                    }}
                    className="ml-1 h-8 rounded-lg border px-3 text-xs font-medium hover:bg-muted disabled:opacity-50"
                  >
                    {busy === f.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      "Turn off"
                    )}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          {ownCount} of {MAX_CUSTOM_FIELDS} fields of your own used. Turning a
          field off hides it everywhere but keeps what was saved, so you can
          turn it back on.
        </p>
      </section>

      <section className="rounded-2xl border bg-card p-5 space-y-5">
        <div>
          <h2 className="font-semibold">Field library</h2>
          <p className="text-sm text-muted-foreground">
            Ready-made fields most schools keep. Turn on the ones you need.
          </p>
        </div>
        {groups.map((group) => (
          <div key={group} className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {group}
            </h3>
            <ul className="divide-y rounded-xl border">
              {FIELD_LIBRARY.filter((f) => f.group === group).map((lib) => {
                const row = byKey.get(lib.key);
                const on = Boolean(row && !row.archived);
                return (
                  <li
                    key={lib.key}
                    className="flex items-center gap-3 px-4 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-sm font-medium">
                        {row?.label ?? lib.label}
                        {lib.sensitive && (
                          <Lock
                            className="h-3.5 w-3.5 text-muted-foreground"
                            aria-label="Kept encrypted"
                          />
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {lib.description ??
                          `${typeLabel(lib.type)}${lib.options ? `: ${lib.options.join(", ")}` : ""}`}
                      </p>
                    </div>
                    {busy === lib.key && (
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    )}
                    <Switch
                      label={`${lib.label}: ${on ? "on" : "off"}`}
                      checked={on}
                      disabled={busy !== null}
                      onChange={(v) => toggleLibrary(lib.key, v)}
                    />
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>

      {offOwn.length > 0 && (
        <section className="rounded-2xl border bg-card p-5 space-y-3">
          <h2 className="font-semibold">Turned off</h2>
          <ul className="divide-y rounded-xl border">
            {offOwn.map((f) => (
              <li
                key={f.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <span className="text-sm text-muted-foreground">{f.label}</span>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    run(
                      f.id,
                      () => setStudentFieldActive(f.id, true),
                      `${f.label} turned on`,
                    )
                  }
                  className="h-8 rounded-lg border px-3 text-xs font-medium hover:bg-muted disabled:opacity-50"
                >
                  Turn on
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <FieldDialog
        open={dialog.open}
        field={dialog.field}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
      />
    </div>
  );
}

/** Adds a field of the school's own, or edits any active field. */
export function FieldDialog({
  open,
  field,
  onOpenChange,
  initial,
  onCreated,
}: Readonly<{
  open: boolean;
  field: FieldRow | null;
  onOpenChange: (open: boolean) => void;
  /** Starting values for a new field, e.g. from a spreadsheet column. */
  initial?: { label: string; type: FieldType; options: string[] };
  onCreated?: (field: {
    key: string;
    label: string;
    type: FieldType;
    options: string[];
    required: boolean;
    showInList: boolean;
  }) => void;
}>) {
  const [label, setLabel] = useState("");
  const [type, setType] = useState<FieldType>("TEXT");
  const [options, setOptions] = useState("");
  const [required, setRequired] = useState(false);
  const [showInList, setShowInList] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLabel(field?.label ?? initial?.label ?? "");
    setType(field?.type ?? initial?.type ?? "TEXT");
    setOptions((field?.options ?? initial?.options ?? []).join("\n"));
    setRequired(field?.required ?? false);
    setShowInList(field?.showInList ?? false);
    setError(null);
  }, [open, field, initial]);

  const lib = field ? libraryField(field.key) : undefined;
  const optionsFixed = Boolean(lib && !lib.optionsEditable);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const list = options
        .split(/\n|,/)
        .map((o) => o.trim())
        .filter(Boolean);
      if (field) {
        const res = await updateStudentField(field.id, {
          label,
          options: type === "SELECT" && !optionsFixed ? list : undefined,
          required,
          showInList,
        });
        if (res.error) return setError(res.error);
        toast.success(`${label.trim()} saved`);
      } else {
        const res = await createStudentField({
          label,
          type,
          options: type === "SELECT" ? list : undefined,
          required,
          showInList,
        });
        if ("error" in res && res.error) return setError(res.error);
        toast.success(`${label.trim()} added`);
        if ("field" in res && res.field) onCreated?.(res.field);
      }
      onOpenChange(false);
    } catch {
      setError("Couldn't save the field. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={field ? `Edit ${field.label}` : "Add a student field"}
      description={
        field
          ? undefined
          : "It shows in the student form, record, template and imports."
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <FormField label="Name" htmlFor="field-label" required>
          <input
            id="field-label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. House, Bus pass number, Hobby"
            maxLength={60}
            className={inputCls}
            autoFocus
          />
        </FormField>

        <FormField
          label="Type"
          htmlFor="field-type"
          description={
            field
              ? "A field's type can't change once it's made, so saved values stay valid."
              : undefined
          }
        >
          <select
            id="field-type"
            value={type}
            onChange={(e) => setType(e.target.value as FieldType)}
            disabled={Boolean(field)}
            className={selectCls}
          >
            {FIELD_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}: {t.hint}
              </option>
            ))}
          </select>
        </FormField>

        {type === "SELECT" && (
          <FormField
            label="Choices"
            htmlFor="field-options"
            description={
              optionsFixed
                ? "This list is fixed so it matches government records."
                : "One per line."
            }
          >
            <textarea
              id="field-options"
              rows={5}
              value={options}
              onChange={(e) => setOptions(e.target.value)}
              disabled={optionsFixed}
              placeholder={"Red\nBlue\nGreen\nYellow"}
              className={textareaCls}
            />
          </FormField>
        )}

        <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
          <input
            type="checkbox"
            checked={required}
            onChange={(e) => setRequired(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-violet-600"
          />
          <span>
            <span className="block font-medium">Required</span>
            <span className="block text-muted-foreground">
              Every student must have it, when added, edited or imported.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
          <input
            type="checkbox"
            checked={showInList}
            onChange={(e) => setShowInList(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-violet-600"
          />
          <span>
            <span className="block font-medium">Show in the student list</span>
            <span className="block text-muted-foreground">
              As a column
              {type === "SELECT" || type === "YES_NO" ? ", with a filter" : ""}.
            </span>
          </span>
        </label>

        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-9 rounded-lg border px-4 text-sm font-medium hover:bg-muted"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50",
            )}
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {field ? "Save" : "Add field"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
