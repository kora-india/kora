"use client";

import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { cn } from "@schoolos/utils";
import { isPlanHead } from "@/lib/fees/fee-plan";

interface Step {
  title: string;
  detail: string;
  done: boolean;
  optional?: boolean;
  action: { label: string } & ({ href: string } | { tab: string });
}

/**
 * The order a school sets fees up in, shown until the steps billing needs
 * are done. Optional steps are listed so they aren't missed.
 */
export function FeeSetupChecklist({
  sessions = [],
  components = [],
  structures = [],
  classes = [],
  students = [],
  concessionCount = 0,
  lateFeeOn = false,
  onOpenTab,
}: Readonly<{
  sessions?: any[];
  components?: any[];
  structures?: any[];
  classes?: any[];
  students?: any[];
  concessionCount?: number;
  lateFeeOn?: boolean;
  onOpenTab: (tab: string) => void;
}>) {
  const current = sessions.find((s: any) => s.isCurrent);
  const heads = components.filter(
    (c: any) => c.isActive !== false && isPlanHead(c),
  );

  const structureById = new Map(structures.map((s: any) => [s.id, s]));
  const hasFees = (c: any) =>
    (c.classFeeStructures ?? []).some((a: any) => {
      const s = structureById.get(a.structureId);
      return (
        s &&
        s.sessionId === current?.id &&
        (s.status ?? "ACTIVE") === "ACTIVE" &&
        (s.items ?? []).length > 0
      );
    });
  const withStudents = new Set(students.map((s: any) => s.classId));
  const missing = classes.filter(
    (c: any) => withStudents.has(c.id) && !hasFees(c),
  );

  const steps: Step[] = [
    {
      title: "Academic year",
      detail: current
        ? `${current.name} is the current year`
        : "Add this year, like 2026-27, and mark it current",
      done: Boolean(current),
      action: {
        label: current ? "View" : "Add",
        href: "/settings/academic-years",
      },
    },
    {
      title: "Fee heads",
      detail: heads.length
        ? `${heads.length} fee ${heads.length === 1 ? "head" : "heads"}: ${heads
            .slice(0, 3)
            .map((h: any) => h.name)
            .join(", ")}${heads.length > 3 ? "…" : ""}`
        : "Add the fees you charge, like Tuition Fee",
      done: heads.length > 0,
      action: { label: heads.length ? "View" : "Add", tab: "plan" },
    },
    {
      title: "Fees for every class",
      detail:
        missing.length === 0
          ? "Every class with students has fees set"
          : `${missing
              .slice(0, 4)
              .map((c: any) => c.name)
              .join(
                ", ",
              )}${missing.length > 4 ? ` and ${missing.length - 4} more` : ""} ${
              missing.length === 1 ? "has" : "have"
            } no fees yet`,
      done: Boolean(current) && heads.length > 0 && missing.length === 0,
      action: { label: "Set fees", tab: "plan" },
    },
    {
      title: "Concessions",
      detail: concessionCount
        ? `${concessionCount} ${concessionCount === 1 ? "concession" : "concessions"}`
        : "Scholarships, sibling or staff discounts",
      done: concessionCount > 0,
      optional: true,
      action: { label: "Open", tab: "plan" },
    },
    {
      title: "Late fee and part payments",
      detail: lateFeeOn ? "Late fee is on" : "Check the rules suit your school",
      done: lateFeeOn,
      optional: true,
      action: { label: "Open", tab: "rules" },
    },
  ];

  const required = steps.filter((s) => !s.optional);
  const doneCount = required.filter((s) => s.done).length;
  if (doneCount === required.length) return null;

  return (
    <section
      aria-labelledby="fee-setup-title"
      className="rounded-xl border border-violet-200 bg-card p-5 space-y-4 dark:border-violet-900/60"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="fee-setup-title" className="font-semibold">
            Set up fees
          </h2>
          <p className="text-sm text-muted-foreground">
            {doneCount} of {required.length} steps done. Bills can be made once
            all three are.
          </p>
        </div>
        <div
          className="h-2 w-full overflow-hidden rounded-full bg-muted sm:w-48"
          role="progressbar"
          aria-label="Fee setup progress"
          aria-valuenow={doneCount}
          aria-valuemin={0}
          aria-valuemax={required.length}
        >
          <div
            className="h-full rounded-full bg-violet-600 transition-all"
            style={{ width: `${(doneCount / required.length) * 100}%` }}
          />
        </div>
      </div>
      <ol className="divide-y rounded-lg border">
        {steps.map((step, i) => (
          <li key={step.title} className="flex items-center gap-3 px-4 py-3">
            {step.done ? (
              <CheckCircle2
                className="h-5 w-5 shrink-0 text-emerald-600"
                aria-label="Done"
              />
            ) : (
              <Circle
                className="h-5 w-5 shrink-0 text-muted-foreground/60"
                aria-label="Not done"
              />
            )}
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  "text-sm font-medium",
                  step.done && "text-muted-foreground",
                )}
              >
                {i + 1}. {step.title}
                {step.optional && (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    Optional
                  </span>
                )}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {step.detail}
              </p>
            </div>
            {"href" in step.action ? (
              <Link
                href={step.action.href}
                className="inline-flex h-8 shrink-0 items-center rounded-lg border px-3 text-xs font-medium hover:bg-muted"
              >
                {step.action.label}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => onOpenTab((step.action as { tab: string }).tab)}
                className={cn(
                  "inline-flex h-8 shrink-0 items-center rounded-lg px-3 text-xs font-medium",
                  !step.done && !step.optional
                    ? "bg-violet-600 text-white hover:bg-violet-700"
                    : "border hover:bg-muted",
                )}
              >
                {step.action.label}
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
