"use client";

import { Building2, Check, Crown, Layers, type LucideIcon } from "lucide-react";
import { cn } from "@schoolos/utils";
import {
  bestYearlySaving,
  cycleUnit,
  formatInr,
  formatPlanPrice,
  yearlySavingPercent,
  type BillingCycle,
  type PaidPlanId,
  type PlanCatalog,
  type PlanDefinition,
} from "@/lib/plans";

/**
 * Pieces of a plan card shared by setup and billing: the icon, the price for
 * a billing cycle, the benefit list, labels, and the Monthly/Yearly switch.
 */

const PLAN_ICONS: Record<PaidPlanId, LucideIcon> = {
  BASIC: Layers,
  PRO: Crown,
  ENTERPRISE: Building2,
};

export function PlanIcon({ plan }: Readonly<{ plan: PlanDefinition }>) {
  const Icon = PLAN_ICONS[plan.id] ?? Layers;
  return (
    <span
      aria-hidden
      className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600 ring-1 ring-violet-100 dark:bg-violet-950/50 dark:text-violet-300 dark:ring-violet-900/60"
    >
      <Icon className="h-5 w-5" />
    </span>
  );
}

export function PlanPrice({
  plan,
  cycle,
}: Readonly<{ plan: PlanDefinition; cycle: BillingCycle }>) {
  const saving = yearlySavingPercent(plan);
  return (
    <div>
      <p className="flex items-baseline gap-1">
        <span className="text-3xl font-bold tracking-tight tabular-nums">
          {formatPlanPrice(plan, cycle)}
        </span>
        <span className="text-sm text-muted-foreground">
          / {cycleUnit(cycle)}
        </span>
      </p>
      <p className="mt-1 min-h-4 text-xs text-muted-foreground">
        {cycle === "YEARLY"
          ? `${formatInr(Math.round(plan.yearlyPriceInr / 12))} a month, paid yearly${saving > 0 ? ` · save ${saving}%` : ""}`
          : `or ${formatPlanPrice(plan, "YEARLY")} a year`}
      </p>
    </div>
  );
}

export function PlanFeatures({ features }: Readonly<{ features: string[] }>) {
  return (
    <ul className="space-y-2.5 text-sm">
      {features.map((feature) => (
        <li key={feature} className="flex gap-2.5">
          <Check
            className="mt-0.5 h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400"
            aria-hidden
          />
          <span>{feature}</span>
        </li>
      ))}
    </ul>
  );
}

export function PlanBadge({
  children,
  tone = "violet",
}: Readonly<{
  children: React.ReactNode;
  tone?: "violet" | "muted" | "green";
}>) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
        tone === "violet" &&
          "bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-300",
        tone === "muted" && "bg-muted text-muted-foreground",
        tone === "green" &&
          "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
      )}
    >
      {children}
    </span>
  );
}

/** The corner tab on the most popular plan. */
export function PopularRibbon() {
  return (
    <span className="absolute -top-px right-4 inline-flex items-center gap-1 rounded-b-lg bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm dark:bg-violet-500">
      <Crown className="h-3 w-3 fill-amber-300 text-amber-300" aria-hidden />
      Most popular
    </span>
  );
}

/** Monthly or Yearly, with the best yearly saving beside it. */
export function CycleToggle({
  plans,
  cycle,
  onChange,
}: Readonly<{
  plans: PlanCatalog;
  cycle: BillingCycle;
  onChange: (cycle: BillingCycle) => void;
}>) {
  const saving = bestYearlySaving(plans);
  const option = (value: BillingCycle, label: React.ReactNode) => (
    <label
      className={cn(
        "relative inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
        cycle === value
          ? "bg-violet-100 text-violet-800 shadow-sm dark:bg-violet-900/60 dark:text-violet-100"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      <input
        type="radio"
        name="billing-cycle"
        value={value}
        checked={cycle === value}
        onChange={() => onChange(value)}
        className="sr-only"
      />
      {label}
    </label>
  );
  return (
    <div
      role="radiogroup"
      aria-label="How often to pay"
      className="inline-flex items-center gap-1 rounded-xl border bg-card p-1 shadow-sm"
    >
      {option("MONTHLY", "Monthly")}
      {option(
        "YEARLY",
        <>
          Yearly
          {saving > 0 && (
            <PlanBadge tone="green">Save up to {saving}%</PlanBadge>
          )}
        </>,
      )}
    </div>
  );
}
