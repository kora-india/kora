"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Loader2, Search } from "lucide-react";
import { formatCurrency } from "@schoolos/utils";
import { cn } from "@schoolos/utils";
import { Dialog } from "@/components/ui/dialog";
import { FormField, inputCls, selectCls } from "@/components/ui/form-field";
import { saveConcession } from "@/lib/actions/fee-plan";
import { useConfirmAction } from "@/components/ui/confirm-provider";
import { applyConcession, perLabel } from "@/lib/fees/fee-plan";

export type ConcessionKind = "DISCOUNT" | "FIXED" | "EXEMPT";

export interface ConcessionStudent {
  id: string;
  name: string;
  rollNumber?: string | null;
  classId: string;
  className: string;
}

export interface ConcessionHead {
  id: string;
  name: string;
  frequency: string;
}

export interface ExistingConcession {
  componentId: string;
  isExempt: boolean;
  discountAmount: number;
  amount: number | null;
  note?: string | null;
}

const KINDS: { value: ConcessionKind; label: string; hint: string }[] = [
  { value: "DISCOUNT", label: "Discount", hint: "An amount off every bill" },
  { value: "FIXED", label: "Fixed amount", hint: "Pays this instead" },
  { value: "EXEMPT", label: "Doesn't pay", hint: "Nothing for this fee" },
];

function kindOf(c: ExistingConcession): {
  kind: ConcessionKind;
  value: string;
} {
  if (c.isExempt) return { kind: "EXEMPT", value: "" };
  if (c.amount !== null && c.amount !== undefined)
    return { kind: "FIXED", value: String(c.amount) };
  return {
    kind: "DISCOUNT",
    value: c.discountAmount ? String(c.discountAmount) : "",
  };
}

/**
 * A discount, fixed amount or exemption on one fee head for one student, with
 * what the class pays beside what this student will pay.
 */
export function ConcessionDialog({
  open,
  onOpenChange,
  sessionId,
  sessionName,
  student: fixedStudent,
  students = [],
  heads,
  classAmount,
  existing,
  onSaved,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionId: string;
  sessionName: string;
  /** The student, when opened from their record. */
  student?: ConcessionStudent | null;
  /** Students to choose from, when no student is given. */
  students?: ConcessionStudent[];
  heads: ConcessionHead[];
  /** What the student's class pays for a head, or null if it isn't charged. */
  classAmount: (classId: string, headId: string) => number | null;
  existing?: ExistingConcession | null;
  onSaved?: () => void;
}>) {
  const [student, setStudent] = useState<ConcessionStudent | null>(null);
  const [query, setQuery] = useState("");
  const [headId, setHeadId] = useState("");
  const [kind, setKind] = useState<ConcessionKind>("DISCOUNT");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const confirm = useConfirmAction();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStudent(fixedStudent ?? null);
    setQuery("");
    setHeadId(existing?.componentId ?? "");
    const start = existing
      ? kindOf(existing)
      : { kind: "DISCOUNT" as const, value: "" };
    setKind(start.kind);
    setValue(start.value);
    setNote(existing?.note ?? "");
    setError(null);
  }, [open, fixedStudent, existing]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return students
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.rollNumber?.toLowerCase() === q ||
          s.className.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [students, query]);

  const head = heads.find((h) => h.id === headId) ?? null;
  const classPays =
    student && head ? classAmount(student.classId, head.id) : null;
  // A head the class isn't charged can only be charged to this student.
  const onlyThisStudent = Boolean(student && head && classPays === null);
  const effectiveKind: ConcessionKind = onlyThisStudent ? "FIXED" : kind;
  const numeric = Number(value.replace(/[,₹\s]/g, ""));
  const valueOk =
    effectiveKind === "EXEMPT" || (Number.isFinite(numeric) && numeric > 0);
  const pays =
    head && valueOk
      ? applyConcession(classPays, {
          componentId: head.id,
          isExempt: effectiveKind === "EXEMPT",
          discountAmount: effectiveKind === "DISCOUNT" ? numeric : 0,
          amount: effectiveKind === "FIXED" ? numeric : null,
        })
      : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!student) return setError("Choose a student");
    if (!head) return setError("Choose a fee head");
    if (!valueOk) return setError("Enter an amount");
    const ok = await confirm({
      title: `Save ${student.name}'s concession?`,
      description:
        "It applies to bills made from now on. Bills already made keep their amounts.",
      confirmLabel: "Save concession",
      variant: "default",
      details: [
        { label: "Fee", value: head.name },
        {
          label: "Class pays",
          value:
            classPays === null
              ? "Nothing"
              : `${formatCurrency(classPays)} ${perLabel(head.frequency)}`,
        },
        {
          label: `${student.name.split(" ")[0]} pays`,
          value: `${formatCurrency(pays ?? 0)} ${perLabel(head.frequency)}`,
        },
      ],
    });
    if (!ok) return;
    setSaving(true);
    setError(null);
    try {
      const res = await saveConcession({
        studentId: student.id,
        sessionId,
        componentId: head.id,
        kind: effectiveKind,
        value: effectiveKind === "EXEMPT" ? undefined : numeric,
        note: note.trim() || undefined,
      });
      if (res.error) return setError(res.error);
      toast.success(`Concession saved for ${student.name}`);
      onOpenChange(false);
      onSaved?.();
    } catch {
      setError("Couldn't save the concession. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={existing ? "Edit concession" : "Add a concession"}
      description={`For ${sessionName}. Use it for scholarships, sibling or staff discounts.`}
    >
      <form onSubmit={submit} className="space-y-4">
        {fixedStudent ? (
          <p className="text-sm">
            <span className="font-semibold">{fixedStudent.name}</span>
            <span className="text-muted-foreground">
              {" "}
              · {fixedStudent.className}
            </span>
          </p>
        ) : (
          <FormField label="Student" htmlFor="concession-student" required>
            {student ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border px-3 h-9 text-sm">
                <span className="truncate">
                  <span className="font-medium">{student.name}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {student.className}
                  </span>
                </span>
                {!existing && (
                  <button
                    type="button"
                    onClick={() => setStudent(null)}
                    className="text-xs font-medium text-violet-600 hover:underline dark:text-violet-400"
                  >
                    Change
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    id="concession-student"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search by name, roll number or class"
                    className={cn(inputCls, "pl-9")}
                    autoComplete="off"
                    autoFocus
                  />
                </div>
                {matches.length > 0 && (
                  <ul className="max-h-56 overflow-y-auto rounded-lg border divide-y">
                    {matches.map((s) => (
                      <li key={s.id}>
                        <button
                          type="button"
                          onClick={() => setStudent(s)}
                          className="w-full px-3 py-2 text-left text-sm hover:bg-muted"
                        >
                          <span className="font-medium">{s.name}</span>
                          <span className="text-muted-foreground">
                            {" "}
                            · {s.className}
                            {s.rollNumber ? ` · Roll ${s.rollNumber}` : ""}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {query.trim() && matches.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    No student matches that.
                  </p>
                )}
              </div>
            )}
          </FormField>
        )}

        <FormField label="Fee head" htmlFor="concession-head" required>
          <select
            id="concession-head"
            value={headId}
            onChange={(e) => setHeadId(e.target.value)}
            className={selectCls}
            disabled={Boolean(existing)}
          >
            <option value="">Choose a fee head</option>
            {heads.map((h) => {
              const amount = student
                ? classAmount(student.classId, h.id)
                : null;
              return (
                <option key={h.id} value={h.id}>
                  {h.name}
                  {student
                    ? amount === null
                      ? " (not charged to this class)"
                      : ` (${formatCurrency(amount)} ${perLabel(h.frequency)})`
                    : ""}
                </option>
              );
            })}
          </select>
        </FormField>

        {head && student && onlyThisStudent && (
          <p className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
            {student.className} isn&apos;t charged {head.name}. Enter an amount
            to charge {student.name} only.
          </p>
        )}

        {head && !onlyThisStudent && (
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium mb-1.5">Concession</legend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {KINDS.map((k) => (
                <label
                  key={k.value}
                  className={cn(
                    "flex cursor-pointer flex-col rounded-lg border p-2.5 text-sm transition-colors",
                    kind === k.value
                      ? "border-violet-500 bg-violet-50/60 ring-1 ring-violet-500/30 dark:bg-violet-950/30"
                      : "hover:bg-muted/40",
                  )}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <input
                      type="radio"
                      name="concession-kind"
                      value={k.value}
                      checked={kind === k.value}
                      onChange={() => setKind(k.value)}
                      className="accent-violet-600"
                    />
                    {k.label}
                  </span>
                  <span className="mt-0.5 pl-5 text-xs text-muted-foreground">
                    {k.hint}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {head && effectiveKind !== "EXEMPT" && (
          <FormField
            label={
              effectiveKind === "DISCOUNT"
                ? `Amount off each bill (₹)`
                : onlyThisStudent
                  ? `Charge (₹ ${perLabel(head.frequency)})`
                  : `Pays instead (₹ ${perLabel(head.frequency)})`
            }
            htmlFor="concession-value"
            required
          >
            <input
              id="concession-value"
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="e.g. 500"
              className={inputCls}
            />
          </FormField>
        )}

        {head && student && pays !== null && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-muted/30 p-3 text-sm">
            <span>
              <span className="text-muted-foreground">
                {student.className} pays{" "}
              </span>
              <span className="font-medium">
                {classPays === null ? "nothing" : formatCurrency(classPays)}
              </span>
            </span>
            <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden />
            <span>
              <span className="text-muted-foreground">
                {student.name.split(" ")[0]} pays{" "}
              </span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {formatCurrency(pays)}
              </span>
              <span className="text-muted-foreground">
                {" "}
                {perLabel(head.frequency)}
              </span>
            </span>
          </div>
        )}

        <FormField label="Note" htmlFor="concession-note">
          <input
            id="concession-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Sibling discount, staff ward, scholarship"
            className={inputCls}
            maxLength={200}
          />
        </FormField>

        <p className="text-xs text-muted-foreground">
          Applies to bills made from now on. Bills already made keep their
          amounts; waive those from the student&apos;s fees if needed.
        </p>

        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-9 px-4 text-sm font-medium rounded-lg border hover:bg-muted"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="h-9 px-4 text-sm font-semibold rounded-lg bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-50 inline-flex items-center gap-2"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save concession
          </button>
        </div>
      </form>
    </Dialog>
  );
}
