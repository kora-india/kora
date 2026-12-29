"use client";

import { useFormContext } from "react-hook-form";
import {
  AlertTriangle,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  Headphones,
  Layers,
  Link2,
  Pencil,
  School,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@schoolos/utils";
import {
  TRIAL_MONTHS,
  UPI_AUTOPAY_MAX_INR,
  cycleUnit,
  fitsUpiAutopay,
  formatInr,
  formatLimit,
  formatPlanPrice,
  isAvailablePlan,
  paidPlansByPrice,
  trialEndFrom,
  type PaidPlanId,
  type PlanCatalog,
  type PlanDefinition,
} from "@/lib/plans";
import { BUSINESS } from "@/components/landing/landing-content";
import {
  CycleToggle,
  PlanBadge,
  PlanFeatures,
  PlanIcon,
  PlanPrice,
  PopularRibbon,
} from "@/components/plans/plan-card";
import {
  GRADING_OPTIONS,
  academicSessionOptions,
  describeClasses,
  fitsPlan,
  formatDay,
  recommendedPlan,
  type PlanChoice,
  type SavedPayment,
  type SetupInput,
  type StepId,
} from "../setup-model";

const labelFor = (
  options: { value: string; label: string }[],
  value?: string,
) => options.find((o) => o.value === value)?.label ?? value ?? "";

/** Beside the step's heading: what AutoPay promises, and where to get help. */
export function PlanStepAside() {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-3 text-sm">
      <div className="flex items-center gap-2.5">
        <ShieldCheck
          className="h-6 w-6 shrink-0 text-violet-600 dark:text-violet-400"
          aria-hidden
        />
        <div className="leading-tight">
          <p className="font-semibold">Secure &amp; flexible</p>
          <p className="text-xs text-muted-foreground">
            Change or cancel anytime
          </p>
        </div>
      </div>
      <div className="hidden h-8 w-px bg-border sm:block" aria-hidden />
      <a
        href={BUSINESS.phoneHref}
        className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Headphones
          className="h-6 w-6 shrink-0 text-violet-600 dark:text-violet-400"
          aria-hidden
        />
        <span className="leading-tight">
          <span className="block font-semibold">Need help?</span>
          <span className="block text-xs text-muted-foreground">
            Call {BUSINESS.phone}
          </span>
        </span>
      </a>
    </div>
  );
}

function Detail({
  icon: Icon,
  term,
  children,
}: Readonly<{ icon: LucideIcon; term: string; children: React.ReactNode }>) {
  return (
    <div className="flex min-w-0 items-center gap-3 lg:border-l lg:pl-5 lg:first:border-l-0 lg:first:pl-0">
      <Icon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{term}</dt>
        <dd className="truncate text-sm font-semibold">{children || "—"}</dd>
      </div>
    </div>
  );
}

/** The school as set up so far, with one way back to change it. */
export function SchoolSummary({
  onEdit,
}: Readonly<{ onEdit: (step: StepId) => void }>) {
  const { getValues } = useFormContext<SetupInput>();
  const v = getValues();
  const session = academicSessionOptions().find(
    (s) => s.value === v.academicSession,
  );
  // "CBSE (9-point)" rather than "CBSE (CBSE 9-point)".
  const gradingLabel = labelFor(GRADING_OPTIONS, v.gradingSystem);
  const grading =
    v.board && gradingLabel.startsWith(`${v.board} `)
      ? gradingLabel.slice(v.board.length + 1)
      : gradingLabel;

  return (
    <section
      aria-labelledby="school-details-heading"
      className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6"
    >
      <div className="flex items-start gap-4">
        <span
          aria-hidden
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/50 dark:text-violet-300"
        >
          <School className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="school-details-heading" className="text-base font-bold">
            Your school details
          </h2>
          <p className="text-sm text-muted-foreground">
            Review your information before choosing a plan.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onEdit(1)}
          aria-label="Edit school details"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border bg-background px-3 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden />
          <span className="hidden sm:inline">Edit details</span>
        </button>
      </div>
      <dl className="mt-5 grid gap-4 border-t pt-5 sm:grid-cols-2 lg:grid-cols-5 lg:gap-0">
        <Detail icon={School} term="School name">
          {v.name}
        </Detail>
        <Detail icon={Link2} term="School ID">
          {v.subdomain}
        </Detail>
        <Detail icon={Layers} term="Board">
          {[v.board, grading && `(${grading})`].filter(Boolean).join(" ")}
        </Detail>
        <Detail icon={CalendarDays} term="Session">
          {session?.label ?? v.academicSession}
        </Detail>
        <Detail icon={BookOpen} term="Classes">
          {describeClasses(v.classes ?? [])}
        </Detail>
      </dl>
    </section>
  );
}

function OverLimit({
  limit,
  students,
}: Readonly<{ limit: number; students: number }>) {
  return (
    <p className="mt-4 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
      Covers {formatLimit(limit)} students; you expect {formatLimit(students)}.
    </p>
  );
}

function PlanOption({
  plan,
  choice,
  suggested,
  students,
  plans,
  onChoose,
}: Readonly<{
  plan: PlanDefinition;
  choice: PlanChoice;
  suggested: PaidPlanId | null;
  students: number;
  plans: PlanCatalog;
  onChoose: (plan: PaidPlanId) => void;
}>) {
  const { id } = plan;
  const open = isAvailablePlan(plan);
  const selected = open && choice.plan === id;
  return (
    <label
      className={cn(
        "group relative flex flex-col rounded-2xl border bg-card p-6 shadow-sm transition-[border-color,box-shadow,background-color] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background",
        open ? "cursor-pointer" : "cursor-not-allowed",
        selected
          ? "border-violet-500 bg-gradient-to-b from-violet-50 to-card ring-1 ring-violet-500/40 dark:from-violet-950/40"
          : open && "hover:border-foreground/25 hover:shadow-md",
      )}
    >
      <input
        type="radio"
        name="plan-choice"
        value={id}
        checked={selected}
        disabled={!open}
        onChange={() => onChoose(id)}
        className="sr-only"
        aria-label={
          open
            ? `${plan.name}, ${formatPlanPrice(plan, choice.cycle)} a ${cycleUnit(choice.cycle)}`
            : `${plan.name}, coming soon`
        }
      />
      {plan.popular && open && <PopularRibbon />}
      <div className={cn("flex flex-1 flex-col", !open && "opacity-60")}>
        <PlanIcon plan={plan} />
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-lg font-bold">{plan.name}</span>
          {!open ? (
            <PlanBadge tone="muted">Coming soon</PlanBadge>
          ) : (
            suggested === id && <PlanBadge>Fits your school</PlanBadge>
          )}
        </div>
        <p className="mt-1 min-h-10 text-sm text-muted-foreground">
          {plan.tagline}
        </p>
        <div className="mt-4">
          <PlanPrice plan={plan} cycle={choice.cycle} />
        </div>
        {open && (
          <p className="mt-3">
            <PlanBadge tone="green">{TRIAL_MONTHS} months free</PlanBadge>
          </p>
        )}
        <div className="mt-5 flex-1">
          <PlanFeatures features={plan.features} />
        </div>
        {open && !fitsPlan(plans, id, students) && (
          <OverLimit limit={plan.limits.maxStudents} students={students} />
        )}
      </div>
      <span
        aria-hidden
        className={cn(
          "mt-6 inline-flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors",
          selected
            ? "bg-violet-600 text-white shadow-sm dark:bg-violet-500"
            : open
              ? "border bg-background group-hover:bg-muted"
              : "border border-dashed text-muted-foreground",
        )}
      >
        {selected ? (
          <>
            <Check className="h-4 w-4" />
            {plan.name} selected
          </>
        ) : open ? (
          `Choose ${plan.name}`
        ) : (
          "Coming soon"
        )}
      </span>
    </label>
  );
}

/** How the trial and AutoPay work, for the plan and cycle chosen. */
function AutopayNote({
  plan,
  choice,
}: Readonly<{ plan: PlanDefinition; choice: PlanChoice }>) {
  const firstCharge = formatDay(trialEndFrom(new Date()));
  const viaUpi = fitsUpiAutopay(plan, choice.cycle);
  return (
    <div className="flex gap-3 rounded-2xl border bg-card p-5 text-sm">
      <ShieldCheck
        className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400"
        aria-hidden
      />
      <div className="space-y-1">
        <p className="font-semibold">How AutoPay works</p>
        <p className="text-muted-foreground">
          You approve AutoPay once
          {viaUpi
            ? " with UPI (or a card or net banking)"
            : " with a card or net banking"}
          . Razorpay checks it with ₹5, which is refunded. Nothing is charged
          until{" "}
          <span className="font-medium text-foreground">{firstCharge}</span>,
          when {formatPlanPrice(plan, choice.cycle)} a {cycleUnit(choice.cycle)}{" "}
          begins. Cancel anytime from Plan &amp; billing before then.
        </p>
        {!viaUpi && (
          <p className="text-xs text-muted-foreground">
            UPI AutoPay covers charges up to {formatInr(UPI_AUTOPAY_MAX_INR)},
            so this one is paid by card or net banking.
          </p>
        )}
      </div>
    </div>
  );
}

export function PlanStep({
  plans,
  choice,
  onChoiceChange,
  savedPayment,
  onEdit,
}: Readonly<{
  plans: PlanCatalog;
  choice: PlanChoice;
  onChoiceChange: (choice: PlanChoice) => void;
  savedPayment: SavedPayment | null;
  onEdit: (step: StepId) => void;
}>) {
  const { getValues } = useFormContext<SetupInput>();
  const students = Number(getValues("expectedStudents")) || 0;
  const suggested = students ? recommendedPlan(plans, students) : null;

  return (
    <>
      <SchoolSummary onEdit={onEdit} />

      {savedPayment ? (
        <div
          role="status"
          className="flex gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-100"
        >
          <CheckCircle2
            className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400"
            aria-hidden
          />
          <div>
            <p className="font-semibold">AutoPay is set up</p>
            <p className="mt-0.5 text-sm opacity-90">
              Your {plans[savedPayment.plan]?.name ?? savedPayment.plan} trial
              is ready. Finish setup to create your school; you won&apos;t be
              asked to approve AutoPay again.
            </p>
          </div>
        </div>
      ) : (
        <section aria-labelledby="select-plan-heading" className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4 pt-2">
            <div>
              <h2
                id="select-plan-heading"
                className="text-xl font-bold tracking-tight"
              >
                Select a plan
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Free for {TRIAL_MONTHS} months, then AutoPay. Change plans
                anytime as your school grows.
              </p>
            </div>
            <CycleToggle
              plans={plans}
              cycle={choice.cycle}
              onChange={(cycle) => onChoiceChange({ ...choice, cycle })}
            />
          </div>

          <div
            role="radiogroup"
            aria-label="Plan"
            className="grid gap-5 md:grid-cols-3"
          >
            {paidPlansByPrice(plans).map((plan) => (
              <PlanOption
                key={plan.id}
                plan={plan}
                plans={plans}
                choice={choice}
                suggested={suggested}
                students={students}
                onChoose={(id) => onChoiceChange({ ...choice, plan: id })}
              />
            ))}
          </div>

          <AutopayNote plan={plans[choice.plan]} choice={choice} />
        </section>
      )}
    </>
  );
}
