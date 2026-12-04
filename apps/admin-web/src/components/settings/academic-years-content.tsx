"use client";

import { useConfirmAction } from "@/components/ui/confirm-provider";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  CalendarRange,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { FormField, inputCls } from "@/components/ui/form-field";
import {
  createAcademicSession,
  updateAcademicSession,
} from "@/lib/actions/fee-settings";

export interface AcademicYear {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
}

const toInput = (d: string) => new Date(d).toISOString().slice(0, 10);
const monthYear = (d: string) =>
  new Date(d).toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

/** A new year's dates: the year after the latest one, or April to March. */
function suggestNext(years: AcademicYear[]) {
  const latest = [...years].sort((a, b) =>
    b.endDate.localeCompare(a.endDate),
  )[0];
  const startYear = latest
    ? new Date(latest.endDate).getUTCFullYear()
    : new Date().getMonth() >= 3
      ? new Date().getFullYear()
      : new Date().getFullYear() - 1;
  return {
    name: `${startYear}-${String(startYear + 1).slice(2)}`,
    startDate: `${startYear}-04-01`,
    endDate: `${startYear + 1}-03-31`,
  };
}

/**
 * The school's academic years. Fees, bills, transport and reports follow the
 * current one.
 */
export function AcademicYearsContent({
  years,
}: Readonly<{ years: AcademicYear[] }>) {
  const [dialog, setDialog] = useState<{
    open: boolean;
    year: AcademicYear | null;
  }>({
    open: false,
    year: null,
  });
  const [form, setForm] = useState({
    name: "",
    startDate: "",
    endDate: "",
    isCurrent: false,
  });
  const [saving, setSaving] = useState(false);
  const confirm = useConfirmAction();
  const [error, setError] = useState<string | null>(null);

  const open = (year: AcademicYear | null) => {
    setForm(
      year
        ? {
            name: year.name,
            startDate: toInput(year.startDate),
            endDate: toInput(year.endDate),
            isCurrent: year.isCurrent,
          }
        : { ...suggestNext(years), isCurrent: years.length === 0 },
    );
    setError(null);
    setDialog({ open: true, year });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Making a year current moves fees, bills and bus routes to it.
    if (form.isCurrent && !dialog.year?.isCurrent) {
      const ok = await confirm({
        title: `Make ${form.name || "this year"} the current year?`,
        description: `New bills, the fee plan and bus fares switch to ${form.name || "it"}${
          current && current.id !== dialog.year?.id
            ? `, and ${current.name} stops being current`
            : ""
        }. Bus routes carry over by themselves.`,
        confirmLabel: "Make current",
        variant: "default",
      });
      if (!ok) return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = dialog.year
        ? await updateAcademicSession(dialog.year.id, form)
        : await createAcademicSession(form);
      if (res.error) return setError(res.error);
      toast.success(dialog.year ? "Academic year saved" : `${form.name} added`);
      setDialog({ open: false, year: null });
    } catch {
      setError("Couldn't save the academic year. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const current = years.find((y) => y.isCurrent);

  return (
    <div className="max-w-3xl space-y-6">
      <section className="rounded-2xl border bg-card p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-violet-50 p-2.5 text-violet-600 dark:bg-violet-950/40 dark:text-violet-400">
              <CalendarRange className="h-5 w-5" aria-hidden />
            </div>
            <div>
              <h2 className="font-semibold">Academic years</h2>
              <p className="text-sm text-muted-foreground">
                Fees, bills, bus routes and reports follow the current year.
                When a new year starts, add it here and make it current.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => open(null)}
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700"
          >
            <Plus className="h-4 w-4" aria-hidden />
            Add year
          </button>
        </div>

        {years.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            No academic years yet. Add this year to start setting fees.
          </p>
        ) : (
          <ul className="divide-y rounded-xl border">
            {years.map((y) => (
              <li
                key={y.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div>
                  <p className="flex items-center gap-2 font-medium">
                    {y.name}
                    {y.isCurrent && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" aria-hidden />
                        Current
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {monthYear(y.startDate)} – {monthYear(y.endDate)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => open(y)}
                  aria-label={`Edit ${y.name}`}
                  className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {current && (
          <p className="text-sm text-muted-foreground">
            Starting a new year? After adding it, copy last year&apos;s fees in{" "}
            <Link
              href="/fees?tab=plan"
              className="font-medium text-violet-600 hover:underline dark:text-violet-400"
            >
              Fees → Fee Plan
            </Link>
            . Bus routes carry over by themselves.
          </p>
        )}
      </section>

      <Dialog
        open={dialog.open}
        onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))}
        title={
          dialog.year ? `Edit ${dialog.year.name}` : "Add an academic year"
        }
      >
        <form onSubmit={submit} className="space-y-4">
          <FormField label="Name" htmlFor="year-name" required>
            <input
              id="year-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. 2026-27"
              className={inputCls}
            />
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Starts" htmlFor="year-start" required>
              <input
                id="year-start"
                type="date"
                value={form.startDate}
                onChange={(e) =>
                  setForm({ ...form, startDate: e.target.value })
                }
                className={inputCls}
              />
            </FormField>
            <FormField label="Ends" htmlFor="year-end" required>
              <input
                id="year-end"
                type="date"
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                className={inputCls}
              />
            </FormField>
          </div>
          <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
            <input
              type="checkbox"
              checked={form.isCurrent}
              onChange={(e) =>
                setForm({ ...form, isCurrent: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 accent-violet-600"
            />
            <span>
              <span className="block font-medium">
                This is the current year
              </span>
              <span className="block text-muted-foreground">
                New bills and bus fares use the current year.
                {current && !dialog.year?.isCurrent
                  ? ` ${current.name} stops being current.`
                  : ""}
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
              onClick={() => setDialog((d) => ({ ...d, open: false }))}
              className="h-9 rounded-lg border px-4 text-sm font-medium hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Save
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
