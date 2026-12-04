"use client";

import React, { useState, useMemo } from "react";
import { generateMonthlyFees } from "@/lib/actions/fee-generator";
import { toast } from "sonner";
import {
  Loader2,
  Calendar,
  Sparkles,
  Layers,
  Users,
  AlertTriangle,
  History,
  CheckCircle2,
  ArrowRight,
  CheckSquare,
  Square,
  Search,
} from "lucide-react";
import Link from "next/link";
import { FormField, inputCls } from "@/components/ui/form-field";
import { formatCurrency } from "@schoolos/utils";
import {
  formatPeriodLabel,
  isPeriodWithinSession,
  monthsIntoSession,
  parsePeriodKey,
  toPeriodKey,
} from "@/lib/fees/billing-period";
import { calendarDateInTimeZone, resolveTimeZone } from "@/lib/fees/timezone";
import { useConfirmAction } from "@/components/ui/confirm-provider";

const STATUS_LABEL: Record<string, string> = {
  PAID: "Paid",
  PARTIAL: "Part paid",
  PENDING: "Due",
  OVERDUE: "Overdue",
  WAIVED: "Waived",
};

/** The 1st of the month after today, in the school's time zone: "1 January 2027". */
function nextFirstOfMonth(timeZone?: string | null) {
  const [y, m] = calendarDateInTimeZone(resolveTimeZone(timeZone))
    .split("-")
    .map(Number);
  const next = m === 12 ? toPeriodKey(y + 1, 1) : toPeriodKey(y, m + 1);
  return `1 ${formatPeriodLabel(next)}`;
}

/** Default due date for a billing month: the 10th, as "YYYY-MM-DD". */
const defaultDueDate = (periodKey: string) => `${periodKey}-10`;
const defaultTitle = (periodKey: string) =>
  `${formatPeriodLabel(periodKey)} Fees`;

interface GeneratorTabProps {
  sessions?: any[];
  classes?: any[];
  structures?: any[];
  students?: any[];
  recentCharges?: any[];
  school?: any;
  canEdit?: boolean;
}

export function GeneratorTab({
  sessions = [],
  classes = [],
  structures = [],
  students = [],
  recentCharges = [],
  school,
  canEdit = false,
}: Readonly<GeneratorTabProps>) {
  const autoBilling = school?.autoFeeGeneration ?? true;
  const [loading, setLoading] = useState(false);
  const confirm = useConfirmAction();
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [classSearch, setClassSearch] = useState("");
  const activeSession = sessions.find((s: any) => s.isCurrent) || sessions[0];

  // B2: the billing month identifies the charge, so generating the same month
  // twice (here or by the monthly cron) never bills a student twice.
  const now = new Date();
  const currentMonthKey = toPeriodKey(now.getFullYear(), now.getMonth() + 1);
  const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const nextMonthKey = toPeriodKey(
    nextMonthDate.getFullYear(),
    nextMonthDate.getMonth() + 1,
  );

  const [billingMonth, setBillingMonth] = useState(currentMonthKey);
  const [feeTitle, setFeeTitle] = useState(defaultTitle(currentMonthKey));
  const [dueDate, setDueDate] = useState(defaultDueDate(currentMonthKey));
  // Title and due date follow the billing month until the user edits them.
  const [titleEdited, setTitleEdited] = useState(false);
  const [dueDateEdited, setDueDateEdited] = useState(false);

  const selectBillingMonth = (periodKey: string) => {
    if (!parsePeriodKey(periodKey)) return;
    setBillingMonth(periodKey);
    if (!titleEdited) setFeeTitle(defaultTitle(periodKey));
    if (!dueDateEdited) setDueDate(defaultDueDate(periodKey));
  };

  const billingMonthInSession =
    !activeSession ||
    isPeriodWithinSession(
      billingMonth,
      new Date(activeSession.startDate),
      new Date(activeSession.endDate),
    );

  // Student count by class map
  const studentCountByClass = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of students) {
      if (s.classId) {
        map[s.classId] = (map[s.classId] || 0) + 1;
      }
    }
    return map;
  }, [students]);

  // B3: a class's plan is its active structure for the active session
  // (classes can have one structure assignment per session).
  const structureByClass = useMemo(() => {
    const map: Record<string, any> = {};
    for (const c of classes) {
      for (const assignment of c.classFeeStructures || []) {
        const struct = structures.find(
          (s: any) => s.id === assignment.structureId,
        );
        if (
          struct &&
          struct.sessionId === activeSession?.id &&
          (struct.status ?? "ACTIVE") === "ACTIVE"
        ) {
          map[c.id] = struct;
          break;
        }
      }
    }
    return map;
  }, [classes, structures, activeSession?.id]);

  // Estimated fee per student for the billing month. Quarterly and half-yearly
  // components are counted in the first month of their period, and yearly and
  // one-time ones in the session's first month; the server also bills them
  // later in the period if they were missed, so this is an estimate.
  const feePerStudentByClass = useMemo(() => {
    const map: Record<string, number> = {};
    const monthIndex =
      activeSession && parsePeriodKey(billingMonth)
        ? monthsIntoSession(new Date(activeSession.startDate), billingMonth)
        : 0;
    const dueThisMonth = (frequency?: string) => {
      switch (frequency) {
        case "QUARTERLY":
          return monthIndex % 3 === 0;
        case "HALF_YEARLY":
          return monthIndex % 6 === 0;
        case "YEARLY":
        case "ONE_TIME":
          return monthIndex === 0;
        case "CUSTOM":
          return false;
        default:
          return true;
      }
    };
    for (const c of classes) {
      const struct = structureByClass[c.id];
      map[c.id] = (struct?.items || []).reduce((sum: number, item: any) => {
        if (item.component?.isActive === false) return sum;
        if (!dueThisMonth(item.component?.frequency)) return sum;
        return sum + Number(item.amount ?? item.component?.amount ?? 0);
      }, 0);
    }
    return map;
  }, [classes, structureByClass, activeSession, billingMonth]);

  // Selected classes metadata
  const selectedClasses = useMemo(() => {
    const idSet = new Set(selectedClassIds);
    return classes.filter((c: any) => idSet.has(c.id));
  }, [classes, selectedClassIds]);

  const classesWithPlan = useMemo(() => {
    return selectedClasses.filter((c: any) => Boolean(structureByClass[c.id]));
  }, [selectedClasses, structureByClass]);

  const classesWithoutPlan = useMemo(() => {
    return selectedClasses.filter((c: any) => !structureByClass[c.id]);
  }, [selectedClasses, structureByClass]);

  const totalStudentsInSelection = useMemo(() => {
    return selectedClasses.reduce(
      (sum: number, c: any) => sum + (studentCountByClass[c.id] || 0),
      0,
    );
  }, [selectedClasses, studentCountByClass]);

  const totalEstimatedBilling = useMemo(() => {
    return classesWithPlan.reduce((sum: number, c: any) => {
      const count = studentCountByClass[c.id] || 0;
      const fee = feePerStudentByClass[c.id] || 0;
      return sum + count * fee;
    }, 0);
  }, [classesWithPlan, studentCountByClass, feePerStudentByClass]);

  // Filtered classes for the selector grid
  const filteredClasses = useMemo(() => {
    if (!classSearch.trim()) return classes;
    const q = classSearch.toLowerCase().trim();
    return classes.filter((c: any) => c.name?.toLowerCase().includes(q));
  }, [classes, classSearch]);

  const allReadyClasses = useMemo(() => {
    return classes.filter((c: any) => Boolean(structureByClass[c.id]));
  }, [classes, structureByClass]);

  // Toggle single class
  const toggleClass = (classId: string) => {
    setSelectedClassIds((prev) =>
      prev.includes(classId)
        ? prev.filter((id) => id !== classId)
        : [...prev, classId],
    );
  };

  // Select all classes
  const selectAllClasses = () => {
    setSelectedClassIds(classes.map((c: any) => c.id));
  };

  // Select only classes with fee plans
  const selectReadyOnly = () => {
    setSelectedClassIds(allReadyClasses.map((c: any) => c.id));
  };

  // Clear selection
  const clearSelection = () => {
    setSelectedClassIds([]);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;

    if (selectedClassIds.length === 0) {
      toast.error("Choose at least one class");
      return;
    }

    if (!feeTitle.trim() || !dueDate || !parsePeriodKey(billingMonth)) {
      toast.error("Choose a month, a bill title and a due date");
      return;
    }

    if (!billingMonthInSession) {
      toast.error(
        `${formatPeriodLabel(billingMonth)} is outside the ${activeSession?.name} session`,
      );
      return;
    }

    if (!activeSession) {
      toast.error("Set the current academic year in Settings first.");
      return;
    }

    if (classesWithPlan.length === 0) {
      toast.error(
        "None of the chosen classes has fees set. Set them in Fee Plan first.",
      );
      return;
    }

    const classNames = classesWithPlan.map((c: any) => c.name);
    const ok = await confirm({
      title: `Make ${formatPeriodLabel(billingMonth)} bills?`,
      description:
        "Every student in these classes gets a bill from the fee plan. Students already billed for this month are skipped.",
      confirmLabel: "Make bills",
      variant: "default",
      details: [
        {
          label: "Classes",
          value:
            classNames.length > 4
              ? `${classNames.slice(0, 4).join(", ")} and ${classNames.length - 4} more`
              : classNames.join(", "),
        },
        { label: "Students", value: String(totalStudentsInSelection) },
        {
          label: "Bills total (about)",
          value: formatCurrency(totalEstimatedBilling),
        },
        {
          label: "Due",
          value: new Date(`${dueDate}T00:00:00`).toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
          }),
        },
      ],
    });
    if (!ok) return;

    setLoading(true);
    // Send the ready classes with plans to be billed
    const targetClassIds = classesWithPlan.map((c: any) => c.id);
    const res = await generateMonthlyFees(
      activeSession.id,
      targetClassIds,
      feeTitle,
      dueDate,
      billingMonth,
    );
    setLoading(false);

    if (res.error) {
      toast.error(res.error);
    } else {
      const monthLabel = formatPeriodLabel(billingMonth);
      if (res.generatedCount && res.generatedCount > 0) {
        toast.success(
          `Made ${monthLabel} bills for ${res.generatedCount} students in ${classesWithPlan.length} ${classesWithPlan.length === 1 ? "class" : "classes"}.`,
        );
      } else {
        toast.info(`Every student already had a ${monthLabel} bill.`);
      }
      if (res.alreadyGeneratedCount && res.alreadyGeneratedCount > 0) {
        toast.info(
          `${res.alreadyGeneratedCount} students already had a ${monthLabel} bill, so they were skipped.`,
        );
      }
      if (res.skippedOrErrors && res.skippedOrErrors.length > 0) {
        toast.warning(
          `${res.skippedOrErrors.length} ${res.skippedOrErrors.length === 1 ? "class was" : "classes were"} skipped: ${res.skippedOrErrors
            .map((e) => e.error)
            .join("; ")}`,
        );
      }
    }
  };

  return (
    <div className="space-y-8">
      {/* How bills get made */}
      <div
        role="note"
        className={`flex flex-col gap-3 rounded-xl border p-4 text-sm sm:flex-row sm:items-center sm:justify-between ${
          autoBilling
            ? "border-violet-200 bg-violet-50/60 dark:border-violet-900/60 dark:bg-violet-950/20"
            : "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30"
        }`}
      >
        <div className="flex items-start gap-3">
          <Calendar
            className={`mt-0.5 h-5 w-5 shrink-0 ${autoBilling ? "text-violet-600 dark:text-violet-400" : "text-amber-600"}`}
            aria-hidden
          />
          {autoBilling ? (
            <p>
              <span className="font-semibold">
                Bills are made automatically on the 1st of each month
              </span>
              , due on the 10th. Next: {nextFirstOfMonth(school?.timezone)}.
              <span className="block text-muted-foreground">
                Use this page only to bill a month early, or a class that missed
                a run. Students already billed for a month are skipped, so
                nobody is billed twice.
              </span>
            </p>
          ) : (
            <p>
              <span className="font-semibold">Automatic bills are off</span>, so
              make each month&apos;s bills here.
            </p>
          )}
        </div>
        {!autoBilling && (
          <Link
            href="/fees?tab=rules"
            className="inline-flex h-9 shrink-0 items-center rounded-lg border bg-background px-3 font-medium hover:bg-muted"
          >
            Turn on in Rules
          </Link>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-card border rounded-2xl p-4 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Academic year
            </p>
            <p className="text-lg font-bold text-foreground">
              {activeSession?.name || "None"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {activeSession?.isCurrent
                ? "Current year"
                : "No current year set"}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-violet-50 dark:bg-violet-950/40 text-violet-600 dark:text-violet-400">
            <Calendar className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border rounded-2xl p-4 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Classes
            </p>
            <p className="text-lg font-bold text-foreground">
              {classes.length} {classes.length === 1 ? "class" : "classes"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {Object.keys(structureByClass).length} with fees set
            </p>
          </div>
          <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400">
            <Layers className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border rounded-2xl p-4 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Students
            </p>
            <p className="text-lg font-bold text-foreground">
              {students.length} {students.length === 1 ? "student" : "students"}
            </p>
            <p className="text-[11px] text-muted-foreground">In all classes</p>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
            <Users className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* 2. MAIN 2-COLUMN BALANCED LAYOUT                              */}
      {/* ------------------------------------------------------------- */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (7 Cols): The Fee Generation Console */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-card border rounded-2xl p-5 md:p-6 shadow-sm space-y-5">
            <div className="flex items-center gap-3 pb-4 border-b">
              <div className="p-2.5 rounded-xl bg-violet-50 dark:bg-violet-950/40 text-violet-600 dark:text-violet-400">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-foreground">
                  Make bills for a month
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Bills every student in the chosen classes from the fee plan.
                </p>
              </div>
            </div>

            <form onSubmit={handleGenerate} className="space-y-5">
              {/* Billing Month */}
              <FormField label="Month" required>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="month"
                    value={billingMonth}
                    onChange={(e) => selectBillingMonth(e.target.value)}
                    className={`${inputCls} max-w-[12rem]`}
                    required
                  />
                  {[currentMonthKey, nextMonthKey].map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => selectBillingMonth(key)}
                      className={`px-2.5 py-1 text-xs rounded-lg font-medium border transition-colors cursor-pointer ${
                        billingMonth === key
                          ? "bg-violet-50 text-violet-700 border-violet-300 dark:bg-violet-950/40 dark:text-violet-300"
                          : "bg-muted/60 hover:bg-violet-50 hover:text-violet-700 dark:hover:bg-violet-950/40 dark:hover:text-violet-300 border-border"
                      }`}
                    >
                      {formatPeriodLabel(key)}
                    </button>
                  ))}
                </div>
                {!billingMonthInSession && (
                  <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400 font-medium">
                    {formatPeriodLabel(billingMonth)} is outside the{" "}
                    {activeSession?.name} session.
                  </p>
                )}
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  Students already billed for this month are skipped. Fees
                  charged every 3 or 6 months, yearly or once are added only
                  when due.
                </p>
              </FormField>

              {/* Title Input */}
              <FormField label="Bill title" required>
                <input
                  value={feeTitle}
                  onChange={(e) => {
                    setFeeTitle(e.target.value);
                    setTitleEdited(true);
                  }}
                  placeholder="e.g. October 2026 Fees"
                  className={inputCls}
                  required
                />
              </FormField>

              {/* Multi-Class Target Selector */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-foreground">
                    Classes <span className="text-destructive">*</span>
                  </label>
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {selectedClassIds.length} of {classes.length} selected
                  </span>
                </div>

                {/* Quick Selection Shortcuts */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-0.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={selectAllClasses}
                      className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-muted/70 hover:bg-muted text-foreground border border-border transition-colors cursor-pointer"
                    >
                      All ({classes.length})
                    </button>
                    <button
                      type="button"
                      onClick={selectReadyOnly}
                      className="px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50 border border-emerald-200/60 dark:border-emerald-800/40 transition-colors cursor-pointer"
                    >
                      With fees set ({allReadyClasses.length})
                    </button>
                  </div>
                  {selectedClassIds.length > 0 && (
                    <button
                      type="button"
                      onClick={clearSelection}
                      className="text-[11px] font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {/* Search / Filter Input */}
                {classes.length > 6 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="text"
                      placeholder="Find a class"
                      value={classSearch}
                      onChange={(e) => setClassSearch(e.target.value)}
                      className="w-full h-8 pl-8 pr-3 text-xs rounded-lg border bg-muted/20 focus:bg-background focus:outline-none focus:ring-1 focus:ring-violet-500 transition-all placeholder:text-muted-foreground/70"
                    />
                  </div>
                )}

                {/* Class Selection Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-60 overflow-y-auto p-1.5 border rounded-xl bg-muted/10">
                  {filteredClasses.map((c: any) => {
                    const isSelected = selectedClassIds.includes(c.id);
                    const hasPlan = Boolean(structureByClass[c.id]);
                    const studentCount = studentCountByClass[c.id] || 0;

                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleClass(c.id)}
                        className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          isSelected
                            ? "border-violet-600 bg-violet-50/70 dark:bg-violet-950/40 shadow-xs ring-1 ring-violet-500/30"
                            : "border-border/70 bg-card hover:bg-muted/40"
                        }`}
                      >
                        <div className="mt-0.5 text-violet-600 dark:text-violet-400 shrink-0">
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                          ) : (
                            <Square className="w-4 h-4 text-muted-foreground/60" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-xs font-bold text-foreground truncate leading-tight">
                            {c.name}
                          </p>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] text-muted-foreground font-medium">
                              {studentCount}{" "}
                              {studentCount === 1 ? "student" : "students"}
                            </span>
                            <span className="text-[10px] text-muted-foreground/50">
                              •
                            </span>
                            {hasPlan ? (
                              <span className="inline-flex items-center text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                Fees set
                              </span>
                            ) : (
                              <span className="inline-flex items-center text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                                No fees set
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  {filteredClasses.length === 0 && (
                    <div className="col-span-full text-center py-6 text-xs text-muted-foreground">
                      No classes found matching &quot;{classSearch}&quot;
                    </div>
                  )}
                </div>
              </div>

              {/* Pre-Flight Inspection Card for Selected Classes */}
              {selectedClassIds.length > 0 && (
                <div className="p-4 rounded-xl border bg-muted/30 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-foreground">
                      Before you make the bills
                    </span>
                    {classesWithoutPlan.length === 0 ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="w-3 h-3" /> All have fees set
                      </span>
                    ) : classesWithPlan.length > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        <AlertTriangle className="w-3 h-3" />{" "}
                        {classesWithoutPlan.length} without fees
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                        <AlertTriangle className="w-3 h-3" /> No fees set
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs pt-1 border-t">
                    <div>
                      <p className="text-muted-foreground text-[11px]">
                        Classes
                      </p>
                      <p className="font-bold text-foreground">
                        {classesWithPlan.length} of {selectedClassIds.length} to
                        bill
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground text-[11px]">
                        Students
                      </p>
                      <p className="font-bold text-foreground">
                        {totalStudentsInSelection}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground text-[11px]">
                        Bills total (about)
                      </p>
                      <p className="font-bold text-emerald-600">
                        {formatCurrency(totalEstimatedBilling)}
                      </p>
                    </div>
                  </div>

                  {classesWithoutPlan.length > 0 && (
                    <p className="text-xs text-amber-700 dark:text-amber-300 font-medium bg-amber-50 dark:bg-amber-950/40 p-2.5 rounded-lg border border-amber-200 dark:border-amber-800/40">
                      <span className="font-bold">
                        {classesWithoutPlan.map((c: any) => c.name).join(", ")}
                      </span>{" "}
                      {classesWithoutPlan.length === 1 ? "has" : "have"} no fees
                      set and will be skipped. Set their fees in{" "}
                      <Link href="/fees?tab=plan" className="underline">
                        Fee Plan
                      </Link>
                      .
                    </p>
                  )}

                  {classesWithPlan.length === 0 && (
                    <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                      None of the chosen classes has fees set. Set them in Fee
                      Plan first.
                    </p>
                  )}
                </div>
              )}

              {/* Due Date Picker */}
              <FormField label="Due date" required>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => {
                    setDueDate(e.target.value);
                    setDueDateEdited(true);
                  }}
                  className={inputCls}
                  required
                />
              </FormField>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={
                  loading ||
                  !canEdit ||
                  selectedClassIds.length === 0 ||
                  classesWithPlan.length === 0 ||
                  !billingMonthInSession
                }
                className="w-full h-11 bg-violet-600 hover:bg-violet-700 text-white rounded-xl font-bold text-xs transition-colors flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      Making bills for {classesWithPlan.length}{" "}
                      {classesWithPlan.length === 1 ? "class" : "classes"}…
                    </span>
                  </>
                ) : selectedClassIds.length === 0 ? (
                  <span>Choose classes to bill</span>
                ) : (
                  <>
                    <span>
                      Make bills for {classesWithPlan.length}{" "}
                      {classesWithPlan.length === 1 ? "class" : "classes"} (
                      {totalStudentsInSelection} students)
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Right Column (5 Cols): Generation Rules & History */}
        <div className="lg:col-span-5 space-y-6">
          {/* Automated Settlement Rules */}
          <div className="bg-card border rounded-2xl p-5 shadow-sm space-y-3.5">
            <div className="flex items-center gap-2.5 pb-2 border-b">
              <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">
                  How bills are worked out
                </h3>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-2.5 rounded-xl bg-muted/40 border space-y-1">
                <p className="font-bold text-foreground">
                  Fees from the fee plan
                </p>
                <p className="text-muted-foreground text-[11px] leading-relaxed">
                  Each student is billed their class&apos;s fees, with any
                  concession of theirs applied.
                </p>
              </div>

              <div className="p-2.5 rounded-xl bg-muted/40 border space-y-1">
                <p className="font-bold text-foreground">
                  Advance payments used first
                </p>
                <p className="text-muted-foreground text-[11px] leading-relaxed">
                  Money a parent paid in advance is taken off the new bill.
                </p>
              </div>

              <div className="p-2.5 rounded-xl bg-muted/40 border space-y-1">
                <p className="font-bold text-foreground">Bus fares added</p>
                <p className="text-muted-foreground text-[11px] leading-relaxed">
                  Students on a bus route have their stop fare from Transport
                  added.
                </p>
              </div>
            </div>
          </div>

          {/* Recent Generation History */}
          <div className="bg-card border rounded-2xl p-5 shadow-sm space-y-3.5">
            <div className="flex items-center justify-between pb-2 border-b">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-violet-600" />
                <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">
                  Recent bills
                </h3>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
                {recentCharges.slice(0, 5).length} shown
              </span>
            </div>

            <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
              {recentCharges.slice(0, 8).map((charge: any) => {
                const totalAmt = charge.items?.reduce(
                  (sum: number, i: any) => sum + Number(i.amount || 0),
                  0,
                );
                return (
                  <div
                    key={charge.id}
                    className="p-3 rounded-xl border bg-background hover:bg-muted/20 transition-all flex items-center justify-between text-xs"
                  >
                    <div className="space-y-0.5">
                      <p className="font-bold text-foreground">
                        {charge.title}
                      </p>
                      <p className="text-muted-foreground text-[11px]">
                        {charge.student?.name || "Student"} · due{" "}
                        {new Date(charge.dueDate).toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "short",
                        })}
                      </p>
                    </div>

                    <div className="text-right space-y-1">
                      <p className="font-black text-foreground">
                        {formatCurrency(totalAmt)}
                      </p>
                      <span
                        className={`inline-block text-[9px] font-bold px-1.5 py-0.2 rounded uppercase ${
                          charge.status === "PAID"
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : charge.status === "PARTIAL"
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                              : "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                        }`}
                      >
                        {STATUS_LABEL[charge.status] ?? charge.status}
                      </span>
                    </div>
                  </div>
                );
              })}

              {recentCharges.length === 0 && (
                <div className="text-center py-8 border border-dashed rounded-xl bg-muted/10">
                  <p className="text-xs text-muted-foreground">
                    No bills made yet.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
