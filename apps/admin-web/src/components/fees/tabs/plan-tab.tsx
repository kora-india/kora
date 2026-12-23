"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Kori } from "@schoolos/ui";
import {
  AlertTriangle,
  Bus,
  Copy,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Undo2,
} from "lucide-react";
import { cn, formatCurrency } from "@schoolos/utils";
import { selectCls } from "@/components/ui/form-field";
import { useConfirm } from "@/components/ui/use-confirm";
import {
  saveFeePlan,
  removeConcession,
  setFeeHeadActive,
} from "@/lib/actions/fee-plan";
import {
  compareHeads,
  describeConcession,
  frequencyLabel,
  isPlanHead,
  isTransportHead,
  perLabel,
  planTotals,
  sessionMonths,
  applyConcession,
} from "@/lib/fees/fee-plan";
import { FeeHeadDialog, type FeeHead } from "@/components/fees/fee-head-dialog";
import {
  ConcessionDialog,
  type ConcessionStudent,
  type ExistingConcession,
} from "@/components/fees/concession-dialog";
import { CopyFeeStructuresDialog } from "@/components/fees/copy-fee-structures-dialog";

export interface ConcessionRow {
  id: string;
  studentId: string;
  componentId: string;
  isExempt: boolean;
  discountAmount: number | string;
  amount: number | string | null;
  remarks: string | null;
  student: { name: string; rollNumber: string | null; classId: string };
}

interface Props {
  sessions?: any[];
  components?: any[];
  structures?: any[];
  classes?: any[];
  students?: any[];
  concessions?: ConcessionRow[];
  canEdit?: boolean;
}

/** "2,800" → 2800; "" → null; anything else → NaN. */
function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/[,₹\s]/g, "");
  if (cleaned === "") return null;
  return /^\d+(\.\d{1,2})?$/.test(cleaned) ? Number(cleaned) : NaN;
}

/**
 * The fee plan: one row per class, one column per fee head, the amount in
 * each cell. Concessions for single students are listed below it.
 */
export function PlanTab({
  sessions = [],
  components = [],
  structures = [],
  classes = [],
  students = [],
  concessions = [],
  canEdit = false,
}: Readonly<Props>) {
  const { confirm, dialog: confirmDialog } = useConfirm();
  const currentSession = sessions.find((s: any) => s.isCurrent) ?? sessions[0];
  const [sessionId, setSessionId] = useState<string>(currentSession?.id ?? "");
  useEffect(() => {
    if (!sessions.some((s: any) => s.id === sessionId) && currentSession) {
      setSessionId(currentSession.id);
    }
  }, [sessions, sessionId, currentSession]);
  const session = sessions.find((s: any) => s.id === sessionId);
  const months = session
    ? sessionMonths(session.startDate, session.endDate)
    : 12;

  // --- What each class pays now ---------------------------------------------
  const structureById = useMemo(
    () => new Map(structures.map((s: any) => [s.id, s])),
    [structures],
  );
  /** Each class's structure in a year: its latest active one, as billing picks. */
  const plansIn = useCallback(
    (sid: string | undefined) => {
      const map = new Map<string, any>();
      for (const c of classes) {
        const assignment = [...(c.classFeeStructures ?? [])]
          .sort(
            (a: any, b: any) =>
              new Date(b.createdAt ?? 0).getTime() -
              new Date(a.createdAt ?? 0).getTime(),
          )
          .find((a: any) => {
            const s = structureById.get(a.structureId);
            return (
              s && s.sessionId === sid && (s.status ?? "ACTIVE") === "ACTIVE"
            );
          });
        if (assignment)
          map.set(c.id, structureById.get(assignment.structureId));
      }
      return map;
    },
    [classes, structureById],
  );
  const planOf = useMemo(() => plansIn(sessionId), [plansIn, sessionId]);
  const currentPlanOf = useMemo(
    () => plansIn(currentSession?.id),
    [plansIn, currentSession?.id],
  );
  const amountIn = (
    plans: Map<string, any>,
    classId: string,
    headId: string,
  ) => {
    const item = plans
      .get(classId)
      ?.items?.find((i: any) => i.componentId === headId);
    return item ? Number(item.amount ?? item.component?.amount ?? 0) : null;
  };
  const baseAmount = (classId: string, headId: string) =>
    amountIn(planOf, classId, headId);

  // Columns: active plan heads, plus the bus head if a class still prices it.
  const transportInPlan = useMemo(() => {
    const ids = new Set<string>();
    for (const s of planOf.values()) {
      for (const i of s.items ?? []) {
        if (i.component && isTransportHead(i.component)) ids.add(i.componentId);
      }
    }
    return ids;
  }, [planOf]);
  const heads: FeeHead[] = useMemo(
    () =>
      components
        .filter(
          (c: any) =>
            c.isActive !== false &&
            (isPlanHead(c) || transportInPlan.has(c.id)),
        )
        .sort(compareHeads),
    [components, transportInPlan],
  );
  const stoppedHeads = components.filter(
    (c: any) => c.isActive === false && isPlanHead(c),
  );

  const sortedClasses = useMemo(
    () =>
      [...classes].sort(
        (a: any, b: any) =>
          (a.grade ?? 999) - (b.grade ?? 999) ||
          a.name.localeCompare(b.name, undefined, { numeric: true }),
      ),
    [classes],
  );
  const studentCount = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of students) map[s.classId] = (map[s.classId] ?? 0) + 1;
    return map;
  }, [students]);

  // --- Edits -----------------------------------------------------------------
  const [edits, setEdits] = useState<Record<string, Record<string, string>>>(
    {},
  );
  useEffect(() => setEdits({}), [sessionId]);

  const cellText = (classId: string, headId: string) => {
    const edited = edits[classId]?.[headId];
    if (edited !== undefined) return edited;
    const base = baseAmount(classId, headId);
    return base === null ? "" : String(base);
  };
  const setCell = (classId: string, headId: string, value: string) =>
    setEdits((prev) => ({
      ...prev,
      [classId]: { ...prev[classId], [headId]: value },
    }));

  const isCellChanged = (classId: string, headId: string) => {
    const edited = edits[classId]?.[headId];
    if (edited === undefined) return false;
    const parsed = parseAmount(edited);
    if (Number.isNaN(parsed)) return true;
    const base = baseAmount(classId, headId);
    return (parsed || null) !== (base || null);
  };
  const changedClassIds = sortedClasses
    .map((c: any) => c.id)
    .filter((id: string) => heads.some((h) => isCellChanged(id, h.id)));
  const hasInvalid = Object.values(edits).some((row) =>
    Object.values(row).some((v) => Number.isNaN(parseAmount(v))),
  );

  // Once fresh fees arrive, drop edits that now match them, so a saved
  // amount never flashes back to the old one while the page refreshes.
  useEffect(() => {
    setEdits((prev) => {
      const next: typeof prev = {};
      for (const [classId, row] of Object.entries(prev)) {
        const kept = Object.fromEntries(
          Object.entries(row).filter(([headId, value]) => {
            const parsed = parseAmount(value);
            if (Number.isNaN(parsed)) return true;
            return (
              (parsed || null) !== (amountIn(planOf, classId, headId) || null)
            );
          }),
        );
        if (Object.keys(kept).length > 0) next[classId] = kept;
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planOf]);

  const fillColumn = (headId: string, amount: number) =>
    setEdits((prev) => {
      const next = { ...prev };
      for (const c of sortedClasses) {
        next[c.id] = { ...next[c.id], [headId]: String(amount) };
      }
      return next;
    });

  const router = useRouter();
  const [saving, setSaving] = useState(false);
  // Saved, and waiting for the page to show the new fees.
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    if (!refreshing) return;
    if (changedClassIds.length === 0) {
      setRefreshing(false);
      return;
    }
    // Don't wait for ever if the page can't refresh.
    const timer = setTimeout(() => setRefreshing(false), 10_000);
    return () => clearTimeout(timer);
  }, [refreshing, changedClassIds.length]);
  const busy = saving || refreshing;

  const save = async () => {
    if (hasInvalid) {
      toast.error("Some amounts aren't numbers. Fix the cells marked in red.");
      return;
    }
    const names = sortedClasses
      .filter((c: any) => changedClassIds.includes(c.id))
      .map((c: any) => c.name);
    const ok = await confirm({
      title: `Save fees for ${names.length} ${names.length === 1 ? "class" : "classes"}?`,
      description: `New amounts apply to bills made from now on, for ${session?.name ?? "this year"}. Bills already made keep their amounts.${
        unbilledChanged.length > 0
          ? ` ${unbilledChanged.map((c: any) => c.name).join(", ")} will have no fees and won't be billed.`
          : ""
      }`,
      confirmLabel: "Save fees",
      variant: unbilledChanged.length > 0 ? "danger" : "default",
      details: [{ label: "Classes", value: names.join(", ") }],
    });
    if (!ok) return;

    setSaving(true);
    try {
      const res = await saveFeePlan({
        sessionId,
        rows: changedClassIds.map((classId: string) => ({
          classId,
          amounts: Object.fromEntries(
            heads.map((h) => [h.id, parseAmount(cellText(classId, h.id))]),
          ),
        })),
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      setRefreshing(true);
      router.refresh();
      toast.success(
        `Saved fees for ${res.changed} ${res.changed === 1 ? "class" : "classes"}`,
      );
    } catch {
      toast.error("Couldn't save the fee plan. Try again.");
    } finally {
      setSaving(false);
    }
  };

  // --- Dialogs -----------------------------------------------------------------
  const [headDialog, setHeadDialog] = useState<{
    open: boolean;
    head: FeeHead | null;
  }>({
    open: false,
    head: null,
  });
  const [copyOpen, setCopyOpen] = useState(false);
  const [concessionDialog, setConcessionDialog] = useState<{
    open: boolean;
    student: ConcessionStudent | null;
    existing: ExistingConcession | null;
  }>({ open: false, student: null, existing: null });

  // Fill a new head's column once its column exists.
  const [pendingFill, setPendingFill] = useState<{
    headId: string;
    amount: number;
  } | null>(null);
  useEffect(() => {
    if (pendingFill && heads.some((h) => h.id === pendingFill.headId)) {
      fillColumn(pendingFill.headId, pendingFill.amount);
      setPendingFill(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingFill, heads]);

  const otherYearHasPlan = structures.some(
    (s: any) =>
      s.sessionId !== sessionId && (s.status ?? "ACTIVE") === "ACTIVE",
  );
  const thisYearHasPlan = planOf.size > 0;
  // Changed classes with students that will be left with no fees.
  const unbilledChanged = sortedClasses.filter(
    (c: any) =>
      changedClassIds.includes(c.id) &&
      (studentCount[c.id] ?? 0) > 0 &&
      !heads.some((h) => (parseAmount(cellText(c.id, h.id)) ?? 0) > 0),
  );

  // --- Concessions -----------------------------------------------------------
  const className = useMemo(
    () => new Map(classes.map((c: any) => [c.id, c.name as string])),
    [classes],
  );
  const concessionStudents: ConcessionStudent[] = useMemo(
    () =>
      students.map((s: any) => ({
        id: s.id,
        name: s.name,
        rollNumber: s.rollNumber,
        classId: s.classId,
        className: className.get(s.classId) ?? "",
      })),
    [students, className],
  );
  const headName = new Map(components.map((c: any) => [c.id, c]));
  const concessionHeads = components
    .filter((c: any) => c.isActive !== false && isPlanHead(c))
    .map((c: any) => ({ id: c.id, name: c.name, frequency: c.frequency }));
  // Concessions belong to the current year, so they use its fees.
  const currentPlanAmount = (classId: string, headId: string) =>
    amountIn(currentPlanOf, classId, headId);
  const [concessionSearch, setConcessionSearch] = useState("");
  const shownConcessions = concessions.filter((c) => {
    const q = concessionSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      c.student.name.toLowerCase().includes(q) ||
      (className.get(c.student.classId) ?? "").toLowerCase().includes(q) ||
      ((headName.get(c.componentId) as any)?.name ?? "")
        .toLowerCase()
        .includes(q) ||
      (c.remarks ?? "").toLowerCase().includes(q)
    );
  });

  const deleteConcession = async (c: ConcessionRow) => {
    const head = headName.get(c.componentId) as any;
    const ok = await confirm({
      title: "Remove this concession?",
      description: `${c.student.name} will pay the class amount for ${head?.name ?? "this fee"} from the next bill.`,
      confirmLabel: "Remove",
      variant: "danger",
    });
    if (!ok) return;
    const res = await removeConcession(c.id);
    if (res.error) toast.error(res.error);
    else toast.success("Concession removed");
  };

  if (sessions.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-8 text-center space-y-3">
        <p className="font-semibold">Add your academic year first</p>
        <p className="text-sm text-muted-foreground">
          Fees are set for each academic year, like 2026-27.
        </p>
        <Link
          href="/settings/academic-years"
          className="inline-flex h-9 items-center rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700"
        >
          Set up academic years
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* ---------------------------------------------------------------- */}
      {/* Class-wise fees                                                    */}
      {/* ---------------------------------------------------------------- */}
      <section aria-labelledby="fee-plan-title" className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 id="fee-plan-title" className="text-lg font-semibold">
              Class-wise fees
            </h2>
            <p className="text-sm text-muted-foreground">
              What each class pays for each fee head. Leave a cell blank if the
              class doesn&apos;t pay that fee.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Academic year</span>
              <select
                value={sessionId}
                onChange={(e) => {
                  if (changedClassIds.length > 0) {
                    toast.error("Save or discard your changes first");
                    return;
                  }
                  setSessionId(e.target.value);
                }}
                className={cn(selectCls, "w-auto")}
              >
                {sessions.map((s: any) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.isCurrent ? " (current)" : ""}
                  </option>
                ))}
              </select>
            </label>
            {canEdit && otherYearHasPlan && (
              <button
                type="button"
                onClick={() => setCopyOpen(true)}
                className="inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium hover:bg-muted"
              >
                <Copy className="h-4 w-4" aria-hidden />
                Copy from another year
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => setHeadDialog({ open: true, head: null })}
                className="inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium hover:bg-muted"
              >
                <Plus className="h-4 w-4" aria-hidden />
                Add fee head
              </button>
            )}
          </div>
        </div>

        {canEdit && !thisYearHasPlan && otherYearHasPlan && (
          <div className="flex flex-col gap-3 rounded-xl border border-violet-200 bg-violet-50/60 p-4 text-sm sm:flex-row sm:items-center sm:justify-between dark:border-violet-900/60 dark:bg-violet-950/20">
            <p>
              No fees are set for {session?.name} yet. Start from another
              year&apos;s fees, with a fee increase if you like.
            </p>
            <button
              type="button"
              onClick={() => setCopyOpen(true)}
              className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-violet-600 px-4 font-semibold text-white hover:bg-violet-700"
            >
              <Copy className="h-4 w-4" aria-hidden />
              Copy fees
            </button>
          </div>
        )}

        {heads.length === 0 ? (
          <div className="rounded-xl border border-dashed p-8 text-center space-y-3">
            <Kori pose="sleeping" width={128} className="block mx-auto" />
            <p className="font-semibold">No fee heads yet</p>
            <p className="text-sm text-muted-foreground">
              Add the fees your school charges, like Tuition Fee, Computer Fee
              or Annual Charges. Then fill in what each class pays.
            </p>
            {canEdit && (
              <button
                type="button"
                onClick={() => setHeadDialog({ open: true, head: null })}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700"
              >
                <Plus className="h-4 w-4" aria-hidden />
                Add your first fee head
              </button>
            )}
          </div>
        ) : (
          <div className="relative overflow-x-auto rounded-xl border bg-card">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-left align-bottom">
                  <th
                    scope="col"
                    className="sticky left-0 z-10 min-w-[8.5rem] whitespace-nowrap bg-muted/95 px-4 py-3 font-semibold backdrop-blur"
                  >
                    Class
                  </th>
                  {heads.map((h) => {
                    const transport = isTransportHead(h);
                    return (
                      <th
                        key={h.id}
                        scope="col"
                        className="min-w-[8.5rem] px-3 py-3 font-semibold"
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div>
                            <div className="flex items-center gap-1.5">
                              {transport && (
                                <Bus
                                  className="h-3.5 w-3.5 text-amber-600"
                                  aria-hidden
                                />
                              )}
                              {h.name}
                            </div>
                            <div className="text-xs font-normal text-muted-foreground">
                              {frequencyLabel(h.frequency)}
                            </div>
                          </div>
                          {canEdit && !transport && (
                            <button
                              type="button"
                              onClick={() =>
                                setHeadDialog({ open: true, head: h })
                              }
                              aria-label={`Edit ${h.name}`}
                              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </th>
                    );
                  })}
                  <th
                    scope="col"
                    className="min-w-[7rem] px-3 py-3 text-right font-semibold"
                  >
                    Each month
                  </th>
                  <th
                    scope="col"
                    className="min-w-[8rem] px-4 py-3 text-right font-semibold"
                  >
                    Whole year
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedClasses.map((c: any) => {
                  const totals = planTotals(
                    heads.map((h) => ({
                      frequency: h.frequency,
                      amount: parseAmount(cellText(c.id, h.id)) || 0,
                    })),
                    months,
                  );
                  const count = studentCount[c.id] ?? 0;
                  const notBilled =
                    count > 0 && totals.session === 0 && totals.once === 0;
                  return (
                    <tr key={c.id} className="border-b last:border-b-0">
                      <th
                        scope="row"
                        className="sticky left-0 z-10 min-w-[8.5rem] whitespace-nowrap bg-card px-4 py-2 text-left font-medium"
                      >
                        <div>{c.name}</div>
                        <div className="text-xs font-normal text-muted-foreground">
                          {count} {count === 1 ? "student" : "students"}
                          {notBilled && (
                            <span className="ml-1.5 font-medium text-amber-700 dark:text-amber-400">
                              · No fees
                            </span>
                          )}
                        </div>
                      </th>
                      {heads.map((h) => {
                        const text = cellText(c.id, h.id);
                        const invalid = Number.isNaN(parseAmount(text));
                        const changed = isCellChanged(c.id, h.id);
                        return (
                          <td key={h.id} className="px-2 py-1.5">
                            <div className="relative">
                              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground">
                                ₹
                              </span>
                              <input
                                aria-label={`${h.name} for ${c.name}`}
                                inputMode="decimal"
                                value={text}
                                placeholder="–"
                                disabled={!canEdit}
                                onChange={(e) =>
                                  setCell(c.id, h.id, e.target.value)
                                }
                                className={cn(
                                  "h-9 w-full rounded-lg border bg-background pl-6 pr-2 text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-violet-500 disabled:cursor-default disabled:opacity-100",
                                  changed &&
                                    "border-amber-400 bg-amber-50 dark:border-amber-600 dark:bg-amber-950/30",
                                  invalid &&
                                    "border-red-500 ring-1 ring-red-500",
                                )}
                              />
                            </div>
                          </td>
                        );
                      })}
                      <td className="px-3 py-2 text-right tabular-nums">
                        {totals.monthly > 0
                          ? formatCurrency(totals.monthly)
                          : "–"}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        <div className="font-semibold">
                          {totals.session > 0
                            ? formatCurrency(totals.session)
                            : "–"}
                        </div>
                        {totals.once > 0 && (
                          <div className="text-xs text-muted-foreground">
                            + {formatCurrency(totals.once)} on joining
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {transportInPlan.size > 0 && (
          <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              Some classes still have a transport fee here. For those classes it
              replaces each student&apos;s bus fare, and students who don&apos;t
              use the bus pay it too. Clear the transport column so bus fees
              come only from Transport.
            </span>
          </p>
        )}
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <Bus className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            Bus fees aren&apos;t set here. Each student&apos;s stop fare from{" "}
            <Link
              href="/transport"
              className="font-medium text-violet-600 hover:underline dark:text-violet-400"
            >
              Transport
            </Link>{" "}
            is added to their monthly bill. Late fees are set under Rules.
          </span>
        </p>

        {stoppedHeads.length > 0 && canEdit && (
          <p className="text-sm text-muted-foreground">
            Not charged any more:{" "}
            {stoppedHeads.map((h: any, i: number) => (
              <span key={h.id}>
                {i > 0 && ", "}
                {h.name}{" "}
                <button
                  type="button"
                  onClick={async () => {
                    const res = await setFeeHeadActive(h.id, true);
                    if (res.error) toast.error(res.error);
                    else toast.success(`${h.name} will be charged again`);
                  }}
                  className="font-medium text-violet-600 hover:underline dark:text-violet-400"
                >
                  (charge again)
                </button>
              </span>
            ))}
          </p>
        )}

        {/* Save bar */}
        {canEdit && changedClassIds.length > 0 && (
          <div className="sticky bottom-4 z-20 flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-lg sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm">
              <p className="font-semibold">
                {changedClassIds.length}{" "}
                {changedClassIds.length === 1 ? "class" : "classes"} changed
              </p>
              <p className="text-muted-foreground">
                New amounts apply to bills made from now on. Bills already made
                keep their amounts.
                {unbilledChanged.length > 0 &&
                  ` ${unbilledChanged.map((c: any) => c.name).join(", ")} will have no fees, so ${unbilledChanged.length === 1 ? "it" : "they"} won't be billed.`}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={() => setEdits({})}
                disabled={busy}
                className="inline-flex h-9 items-center gap-2 rounded-lg border px-4 text-sm font-medium hover:bg-muted"
              >
                <Undo2 className="h-4 w-4" aria-hidden />
                Discard
              </button>
              <button
                type="button"
                onClick={save}
                disabled={busy || hasInvalid}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {busy ? "Saving…" : "Save fees"}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* Concessions                                                        */}
      {/* ---------------------------------------------------------------- */}
      <section
        id="concessions"
        aria-labelledby="concessions-title"
        className="space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="concessions-title" className="text-lg font-semibold">
              Concessions
            </h2>
            <p className="text-sm text-muted-foreground">
              Scholarships, sibling and staff discounts for single students in{" "}
              {currentSession?.name}. You can also add them from a
              student&apos;s record.
            </p>
          </div>
          {canEdit && currentSession && (
            <button
              type="button"
              onClick={() =>
                setConcessionDialog({
                  open: true,
                  student: null,
                  existing: null,
                })
              }
              className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700"
            >
              <Plus className="h-4 w-4" aria-hidden />
              Add concession
            </button>
          )}
        </div>

        {concessions.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            No concessions yet. Every student pays their class&apos;s fees.
          </p>
        ) : (
          <div className="space-y-3">
            {concessions.length > 8 && (
              <div className="relative max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={concessionSearch}
                  onChange={(e) => setConcessionSearch(e.target.value)}
                  placeholder="Search student, class, fee or note"
                  aria-label="Search concessions"
                  className="h-9 w-full rounded-lg border bg-background pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500"
                />
              </div>
            )}
            <div className="relative overflow-x-auto rounded-xl border bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-left">
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Student
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Fee head
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Concession
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2.5 text-right font-semibold"
                    >
                      Class pays
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2.5 text-right font-semibold"
                    >
                      Student pays
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Note
                    </th>
                    {canEdit && (
                      <th scope="col" className="px-3 py-2.5">
                        <span className="sr-only">Actions</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {shownConcessions.map((c) => {
                    const head = headName.get(c.componentId) as any;
                    const concession = {
                      componentId: c.componentId,
                      isExempt: c.isExempt,
                      discountAmount: Number(c.discountAmount),
                      amount: c.amount === null ? null : Number(c.amount),
                    };
                    const classPays = currentPlanAmount(
                      c.student.classId,
                      c.componentId,
                    );
                    const pays = applyConcession(classPays, concession);
                    const per = head ? perLabel(head.frequency) : "";
                    return (
                      <tr key={c.id} className="border-b last:border-b-0">
                        <td className="px-4 py-2.5">
                          <div className="font-medium">{c.student.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {className.get(c.student.classId)}
                            {c.student.rollNumber
                              ? ` · Roll ${c.student.rollNumber}`
                              : ""}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">{head?.name ?? "Fee"}</td>
                        <td className="px-3 py-2.5">
                          {describeConcession(concession, formatCurrency)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                          {classPays === null
                            ? "Not charged"
                            : `${formatCurrency(classPays)} ${per}`}
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                          {`${formatCurrency(pays)} ${per}`}
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">
                          {c.remarks || "–"}
                        </td>
                        {canEdit && (
                          <td className="px-3 py-2.5">
                            <div className="flex justify-end gap-1">
                              {head && !isPlanHead(head) ? (
                                // Older bus-fee concessions still bill; they
                                // can be removed, and fares change in Transport.
                                <Link
                                  href="/transport"
                                  className="self-center whitespace-nowrap px-1.5 text-xs font-medium text-violet-600 hover:underline dark:text-violet-400"
                                >
                                  Set in Transport
                                </Link>
                              ) : (
                                <button
                                  type="button"
                                  aria-label={`Edit ${c.student.name}'s concession`}
                                  onClick={() =>
                                    setConcessionDialog({
                                      open: true,
                                      student: concessionStudents.find(
                                        (s) => s.id === c.studentId,
                                      ) ?? {
                                        id: c.studentId,
                                        name: c.student.name,
                                        rollNumber: c.student.rollNumber,
                                        classId: c.student.classId,
                                        className:
                                          className.get(c.student.classId) ??
                                          "",
                                      },
                                      existing: {
                                        ...concession,
                                        note: c.remarks,
                                      },
                                    })
                                  }
                                  className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label={`Remove ${c.student.name}'s concession`}
                                onClick={() => deleteConcession(c)}
                                className="rounded-md p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {shownConcessions.length === 0 && (
                <p className="p-4 text-center text-sm text-muted-foreground">
                  No concession matches that.
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      <FeeHeadDialog
        open={headDialog.open}
        onOpenChange={(open) => setHeadDialog((d) => ({ ...d, open }))}
        head={headDialog.head}
        onSaved={(headId, fillAmount) => {
          if (fillAmount !== null)
            setPendingFill({ headId, amount: fillAmount });
        }}
      />
      {currentSession && (
        <ConcessionDialog
          open={concessionDialog.open}
          onOpenChange={(open) => setConcessionDialog((d) => ({ ...d, open }))}
          sessionId={currentSession.id}
          sessionName={currentSession.name}
          student={concessionDialog.existing ? concessionDialog.student : null}
          students={concessionStudents}
          heads={concessionHeads}
          classAmount={currentPlanAmount}
          existing={concessionDialog.existing}
        />
      )}
      <CopyFeeStructuresDialog
        open={copyOpen}
        onOpenChange={setCopyOpen}
        sessions={sessions}
        structures={structures}
        defaultToSessionId={sessionId}
      />
      {confirmDialog}
    </div>
  );
}
