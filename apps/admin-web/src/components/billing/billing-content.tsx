"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Clock, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@schoolos/utils";
import { useConfirmAction } from "@/components/ui/confirm-provider";
import {
  UPI_AUTOPAY_MAX_INR,
  cycleUnit,
  fitsUpiAutopay,
  formatInr,
  formatPlanPrice,
  getPlan,
  isAvailablePlan,
  paidPlansByPrice,
  type BillingCycle,
  type PaidPlanId,
  type PlanCatalog,
  type PlanDefinition,
} from "@/lib/plans";
import { hasLiveMandate, isMandateFailing } from "@/lib/mandate";
import { quoteSwitch, type SwitchQuote } from "@/lib/plan-switch";
import {
  CycleToggle,
  PlanBadge,
  PlanFeatures,
  PlanIcon,
  PlanPrice,
  PopularRibbon,
} from "@/components/plans/plan-card";

interface BillingStatus {
  plan: string;
  cycle: BillingCycle;
  /** Razorpay's status for the school's AutoPay, or null if never set up. */
  mandateStatus: string | null;
  isTrial: boolean;
  isPastDue: boolean;
  isExpired: boolean;
  /** null when the plan has no end date. */
  daysRemaining: number | null;
  trialEndsAt: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  /** What the current paid period is worth, in paise; null if not known. */
  paidAmount: number | null;
}

interface Props {
  /** The live plan catalogue (`getPlanCatalog()`). */
  plans: PlanCatalog;
  schoolName: string;
  /** Only the school admin manages AutoPay; other staff see the status. */
  canPay: boolean;
  status: BillingStatus;
  suggestedPlan: PaidPlanId | null;
}

const formatDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;

const fromPaise = (paise: number) => formatInr(paise / 100);

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** When the school's trial or paid time runs out, if it's still ahead. */
function paidUntil(status: BillingStatus, now = Date.now()): string | null {
  const iso = status.isTrial ? status.trialEndsAt : status.periodEnd;
  return iso && new Date(iso).getTime() > now ? iso : null;
}

function statusLine(status: BillingStatus, plans: PlanCatalog) {
  const plan = getPlan(plans, status.plan);
  const days = status.daysRemaining ?? 0;
  const autopay = hasLiveMandate(status.mandateStatus);
  const charge = `${formatPlanPrice(plan, status.cycle)} a ${cycleUnit(status.cycle)}`;
  const until = formatDate(paidUntil(status));

  if (status.isExpired) {
    return {
      tone: "expired" as const,
      title: "Your plan has ended",
      detail:
        "Turn on AutoPay for a plan to get back in; the first charge is taken at once. Your students, classes and fee records are kept safe.",
    };
  }
  if (status.isTrial) {
    return {
      tone: "trial" as const,
      title: `${plan.name} trial · ${plural(days, "day")} left`,
      detail: autopay
        ? `AutoPay starts on ${until}: ${charge}. Turn it off before then and you won't be charged.`
        : `Turn on AutoPay to keep using Kora after ${until}. Nothing is charged before then.`,
    };
  }
  if (status.isPastDue) {
    return {
      tone: "due" as const,
      title: `${plan.name} · payment due`,
      detail:
        autopay || status.mandateStatus === "pending"
          ? `AutoPay is collecting the payment; Razorpay retries a failed charge. Kora keeps working for ${plural(days, "more day")}.`
          : `AutoPay is off. Turn it on within ${plural(days, "day")} to keep using Kora.`,
    };
  }
  if (autopay) {
    return {
      tone: "active" as const,
      title: `${plan.name} plan · AutoPay on`,
      detail: until
        ? `Next charge: ${formatPlanPrice(plan, status.cycle)} on ${until}, then every ${cycleUnit(status.cycle)}.`
        : `AutoPay charges ${charge}.`,
    };
  }
  return {
    tone: "active" as const,
    title: `${plan.name} plan`,
    detail: until
      ? `Paid until ${until}. Turn on AutoPay to keep going after that.`
      : "Active.",
  };
}

const TONES = {
  expired:
    "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200",
  trial:
    "border-violet-200 bg-violet-50 text-violet-900 dark:border-violet-900/60 dark:bg-violet-950/30 dark:text-violet-200",
  due: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200",
  active:
    "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200",
};

export function BillingContent({
  plans,
  schoolName,
  canPay,
  status,
  suggestedPlan,
}: Readonly<Props>) {
  const router = useRouter();
  const confirm = useConfirmAction();
  const [cycle, setCycle] = useState<BillingCycle>(status.cycle);
  const [busyPlan, setBusyPlan] = useState<PaidPlanId | null>(null);
  const [turningOff, setTurningOff] = useState(false);
  const line = statusLine(status, plans);
  const autopay = hasLiveMandate(status.mandateStatus);
  const deferredTo = paidUntil(status);

  useEffect(() => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    document.body.appendChild(script);
    return () => script.remove();
  }, []);

  const currentPlan = getPlan(plans, status.plan);
  const quoteFor = (plan: PlanDefinition) =>
    quoteSwitch(
      plans,
      {
        plan: status.plan,
        status: status.isTrial ? "TRIAL" : "ACTIVE",
        trialEndsAt: status.trialEndsAt,
        currentPeriodStart: status.periodStart,
        currentPeriodEnd: status.periodEnd,
        paidAmount: status.paidAmount,
      },
      plan.id,
      cycle,
    );

  const turnOnAutopay = async (plan: PlanDefinition, quote: SwitchQuote) => {
    if (quote.kind === "upgrade") {
      const ok = await confirm({
        title: `Switch to ${plan.name}?`,
        description: `${plan.name} starts as soon as you pay. AutoPay then charges ${fromPaise(quote.price)} every ${cycleUnit(cycle)}.`,
        details: [
          {
            label: `${plan.name}, 1 ${cycleUnit(cycle)}`,
            value: fromPaise(quote.price),
          },
          {
            label: `Unused ${currentPlan.name} (${plural(quote.unusedDays, "day")})`,
            value: `−${fromPaise(quote.credit)}`,
          },
          { label: "Pay now", value: fromPaise(quote.charge) },
          {
            label: "Next charge",
            value: formatDate(quote.endsAt.toISOString())!,
          },
        ],
        confirmLabel: `Pay ${fromPaise(quote.charge)}`,
        variant: "default",
      });
      if (!ok) return;
    }
    setBusyPlan(plan.id);
    try {
      const res = await fetch("/api/payment/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: plan.id,
          cycle,
          purpose: "AUTOPAY",
          ...(quote.kind === "upgrade" ? { expectedCharge: quote.charge } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === "AMOUNT_CHANGED") router.refresh();
        throw new Error(data.error || "Couldn't start AutoPay");
      }

      const Razorpay = (window as any).Razorpay;
      if (!Razorpay) {
        throw new Error(
          "The payment window didn't load. Refresh and try again.",
        );
      }
      new Razorpay({
        key: data.keyId,
        subscription_id: data.subscriptionId,
        name: "Kora",
        description: `${plan.name} · ${formatPlanPrice(plan, cycle)}/${cycleUnit(cycle)}`,
        handler: async (response: any) => {
          try {
            const confirmRes = await fetch("/api/payment/confirm", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                razorpay_subscription_id: response.razorpay_subscription_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });
            const confirmed = await confirmRes.json();
            if (!confirmRes.ok) {
              throw new Error(confirmed.error || "We couldn't confirm AutoPay");
            }
            toast.success(
              quote.kind === "upgrade"
                ? `You're on the ${plan.name} plan`
                : `AutoPay is on for the ${plan.name} plan`,
            );
            if (status.isExpired) window.location.href = "/dashboard";
            else {
              setBusyPlan(null);
              router.refresh();
            }
          } catch (err: any) {
            toast.error(
              `${err.message}. If money was taken, contact support with payment ID ${response.razorpay_payment_id}.`,
              { duration: 15000 },
            );
            setBusyPlan(null);
          }
        },
        theme: { color: "#7c3aed" },
        modal: { ondismiss: () => setBusyPlan(null) },
      }).open();
    } catch (err: any) {
      toast.error(err.message);
      setBusyPlan(null);
    }
  };

  const turnOffAutopay = async () => {
    const until = formatDate(deferredTo);
    const ok = await confirm({
      title: "Turn off AutoPay?",
      description: until
        ? `No more charges. Kora keeps working until ${until}, then stops until you turn AutoPay on again. Your data is kept.`
        : "No more charges. Kora stops once your current time runs out, until you turn AutoPay on again. Your data is kept.",
      confirmLabel: "Turn off AutoPay",
    });
    if (!ok) return;
    setTurningOff(true);
    try {
      const res = await fetch("/api/payment/cancel", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't turn off AutoPay");
      toast.success("AutoPay is off");
      router.refresh();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setTurningOff(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950">
      <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 md:py-12">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {schoolName}
            </p>
            <h1 className="text-2xl font-bold tracking-tight">
              Plan &amp; billing
            </h1>
          </div>
          {!status.isExpired && (
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" /> Dashboard
            </Link>
          )}
        </div>

        <div
          className={cn(
            "flex flex-col gap-4 rounded-2xl border p-5 sm:flex-row sm:items-center",
            TONES[line.tone],
          )}
        >
          <div className="flex flex-1 gap-3">
            <Clock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <div>
              <p className="font-semibold">{line.title}</p>
              <p className="mt-0.5 text-sm opacity-90">{line.detail}</p>
            </div>
          </div>
          {canPay && autopay && (
            <button
              type="button"
              onClick={turnOffAutopay}
              disabled={turningOff || busyPlan !== null}
              className="inline-flex h-9 shrink-0 items-center gap-2 self-start rounded-lg border border-current/20 bg-background/60 px-3 text-sm font-medium transition-colors hover:bg-background disabled:opacity-60 sm:self-center"
            >
              {turningOff && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Turn off AutoPay
            </button>
          )}
        </div>

        {isMandateFailing(status.mandateStatus) && (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            The last AutoPay charge didn&apos;t go through. Check the balance or
            limit on the account you approved AutoPay with, or turn on AutoPay
            again below with another account.
          </p>
        )}

        {!canPay && (
          <p className="text-sm text-muted-foreground">
            Only your school admin can choose a plan or change AutoPay.
          </p>
        )}

        <section aria-labelledby="plans-heading" className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2
                id="plans-heading"
                className="text-xl font-bold tracking-tight"
              >
                {autopay ? "Change plan" : "Choose a plan"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {!deferredTo
                  ? "AutoPay takes the first charge as soon as you approve it."
                  : status.isTrial
                    ? `The new plan starts now; AutoPay first charges on ${formatDate(deferredTo)}.`
                    : `A bigger plan costs its price less the days you haven't used. Any other change first charges on ${formatDate(deferredTo)}.`}
              </p>
            </div>
            <CycleToggle plans={plans} cycle={cycle} onChange={setCycle} />
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {paidPlansByPrice(plans).map((plan) => {
              const open = isAvailablePlan(plan);
              const isCurrent =
                !status.isExpired &&
                status.plan === plan.id &&
                status.cycle === cycle &&
                autopay;
              const highlighted =
                open &&
                (suggestedPlan ? suggestedPlan === plan.id : plan.popular);
              const quote = quoteFor(plan);
              // Monthly has to wait, or support has to sort it out.
              const blocked =
                open &&
                !isCurrent &&
                (quote.kind === "yearly-only" || quote.kind === "unknown");
              const label = !open
                ? "Coming soon"
                : isCurrent
                  ? "Your plan"
                  : busyPlan === plan.id
                    ? "Opening AutoPay…"
                    : quote.kind === "yearly-only"
                      ? "Yearly only for now"
                      : quote.kind === "unknown"
                        ? "Contact support to switch"
                        : quote.kind === "upgrade"
                          ? `Pay ${fromPaise(quote.charge)} & switch to ${plan.name}`
                          : autopay
                            ? `Switch to ${plan.name}`
                            : deferredTo
                              ? `Turn on AutoPay`
                              : `Pay ${formatPlanPrice(plan, cycle)} & turn on AutoPay`;
              return (
                <div
                  key={plan.id}
                  className={cn(
                    "relative flex flex-col rounded-2xl border bg-card p-6 shadow-sm",
                    highlighted &&
                      "border-violet-500 bg-gradient-to-b from-violet-50 to-card ring-1 ring-violet-500/40 dark:from-violet-950/40",
                  )}
                >
                  {plan.popular && open && <PopularRibbon />}
                  <div
                    className={cn(
                      "flex flex-1 flex-col",
                      !open && "opacity-60",
                    )}
                  >
                    <PlanIcon plan={plan} />
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold">{plan.name}</h3>
                      {!open && <PlanBadge tone="muted">Coming soon</PlanBadge>}
                      {isCurrent && <PlanBadge tone="green">Current</PlanBadge>}
                    </div>
                    <p className="mt-1 min-h-10 text-sm text-muted-foreground">
                      {plan.tagline}
                    </p>
                    <div className="mt-4">
                      <PlanPrice plan={plan} cycle={cycle} />
                    </div>
                    <div className="mt-5 flex-1">
                      <PlanFeatures features={plan.features} />
                    </div>
                    {open && !isCurrent && quote.kind === "upgrade" && (
                      <p className="mt-4 text-sm">
                        {fromPaise(quote.price)} less {fromPaise(quote.credit)}{" "}
                        for {plural(quote.unusedDays, "unused day")} of{" "}
                        {currentPlan.name}. A full {cycleUnit(cycle)} of{" "}
                        {plan.name} starts today.
                      </p>
                    )}
                    {blocked && quote.kind === "yearly-only" && (
                      <p className="mt-4 text-sm">
                        {currentPlan.name} is paid for until{" "}
                        {formatDate(quote.until.toISOString())}. Choose yearly
                        to switch now, or pay monthly after that.
                      </p>
                    )}
                    {blocked && quote.kind === "unknown" && (
                      <p className="mt-4 text-sm">
                        We can&apos;t see what was paid for {currentPlan.name},
                        so support has to make this switch.
                      </p>
                    )}
                    {open && !fitsUpiAutopay(plan, cycle) && (
                      <p className="mt-4 text-xs text-muted-foreground">
                        Over {formatInr(UPI_AUTOPAY_MAX_INR)}, so AutoPay runs
                        by card or net banking rather than UPI.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={
                      !canPay ||
                      !open ||
                      isCurrent ||
                      blocked ||
                      busyPlan !== null ||
                      turningOff
                    }
                    onClick={() => turnOnAutopay(plan, quote)}
                    className={cn(
                      "mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition-colors disabled:cursor-not-allowed",
                      highlighted && !isCurrent
                        ? "bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-60"
                        : "border bg-background hover:bg-muted disabled:opacity-60",
                    )}
                  >
                    {busyPlan === plan.id && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    )}
                    {label}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden />
          AutoPay runs through Razorpay with UPI, a card or net banking. Turn it
          off anytime here or from your UPI app.
        </p>
      </div>
    </div>
  );
}
