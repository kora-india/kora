"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { CalendarClock, Clock, Loader2, Wallet } from "lucide-react";
import { cn } from "@schoolos/utils";
import { FormField, inputCls, selectCls } from "@/components/ui/form-field";
import {
  saveFeeAutomationSettings,
  saveFeeCollectionPolicy,
  saveLateFeeSettings,
} from "@/lib/actions/fee-settings";
import { useConfirmAction } from "@/components/ui/confirm-provider";

function Switch({
  checked,
  onChange,
  disabled,
  label,
}: Readonly<{
  checked: boolean;
  onChange: (checked: boolean) => void;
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

function Card({
  icon: Icon,
  title,
  description,
  action,
  children,
}: Readonly<{
  icon: React.ElementType;
  title: string;
  description: string;
  action?: React.ReactNode;
  children?: React.ReactNode;
}>) {
  return (
    <section className="rounded-xl border bg-card p-5 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-violet-50 p-2 text-violet-600 dark:bg-violet-950/40 dark:text-violet-400">
            <Icon className="h-4 w-4" aria-hidden />
          </div>
          <div>
            <h2 className="font-semibold">{title}</h2>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** How bills are made, paid and fined. */
export function RulesTab({
  school,
  canEdit = false,
}: Readonly<{ school?: any; canEdit?: boolean }>) {
  const confirm = useConfirmAction();

  // --- Monthly bills -----------------------------------------------------------
  const [auto, setAuto] = useState<boolean>(school?.autoFeeGeneration ?? true);
  const [savingAuto, setSavingAuto] = useState(false);
  const onAutoChange = async (enabled: boolean) => {
    const ok = await confirm(
      enabled
        ? {
            title: "Make bills automatically?",
            description:
              "From the next 1st, each month's bills are made for every student from the fee plan, due on the 10th.",
            confirmLabel: "Turn on",
            variant: "default",
          }
        : {
            title: "Stop making bills automatically?",
            description:
              "No bills are made on the 1st any more. You'll have to make each month's bills yourself under Bills.",
            confirmLabel: "Turn off",
          },
    );
    if (!ok) return;
    setAuto(enabled);
    setSavingAuto(true);
    try {
      const res = await saveFeeAutomationSettings({
        autoFeeGeneration: enabled,
      });
      if (res.error) {
        setAuto(!enabled);
        toast.error(res.error);
      } else {
        toast.success(
          enabled
            ? "Bills will be made automatically on the 1st of each month"
            : "Automatic bills turned off. Make each month's bills under Bills.",
        );
      }
    } catch {
      setAuto(!enabled);
      toast.error("Couldn't change automatic bills. Try again.");
    } finally {
      setSavingAuto(false);
    }
  };

  // --- Part payments -------------------------------------------------------------
  const policyForm = useForm({
    defaultValues: {
      feePaymentMode:
        (school?.feePaymentMode as "FULL_ONLY" | "ALLOW_PARTIAL") ||
        "ALLOW_PARTIAL",
      minPartialPaymentPercentage:
        Number(school?.minPartialPaymentPercentage) || 0,
    },
  });
  const mode = policyForm.watch("feePaymentMode");
  const onPolicySubmit = async (data: any) => {
    const ok = await confirm({
      title: "Change the part-payment rule?",
      description: "It applies to every payment collected from now on.",
      confirmLabel: "Save",
      variant: "default",
      details: [
        {
          label: "Rule",
          value:
            data.feePaymentMode === "FULL_ONLY"
              ? "Full amount only"
              : Number(data.minPartialPaymentPercentage) > 0
                ? `Part payments of at least ${Number(data.minPartialPaymentPercentage)}%`
                : "Part payments of any amount",
        },
      ],
    });
    if (!ok) return;
    try {
      const res = await saveFeeCollectionPolicy({
        feePaymentMode: data.feePaymentMode,
        minPartialPaymentPercentage: Number(
          data.minPartialPaymentPercentage || 0,
        ),
        minPartialPaymentAmount: Number(school?.minPartialPaymentAmount || 0),
      });
      if (res.error) toast.error(res.error);
      else toast.success("Payment rule saved");
    } catch {
      toast.error("Couldn't save the payment rule. Try again.");
    }
  };

  // --- Late fee ------------------------------------------------------------------
  const lateFeeForm = useForm({
    defaultValues: {
      lateFeeEnabled: Boolean(school?.lateFeeEnabled),
      lateFeeAmount: Number(school?.lateFeeAmount) || undefined,
      // The late-fee job fines daily, weekly or monthly; anything older
      // stored (e.g. "PER_TERM") has always been billed monthly.
      lateFeeFrequency: ["DAILY", "WEEKLY", "MONTHLY"].includes(
        school?.lateFeeFrequency,
      )
        ? school.lateFeeFrequency
        : "MONTHLY",
      maxLateFeeCap: Number(school?.maxLateFeeCap) || undefined,
    },
  });
  const lateOn = lateFeeForm.watch("lateFeeEnabled");
  const onLateFeeSubmit = async (data: any) => {
    const every: Record<string, string> = {
      DAILY: "each day",
      WEEKLY: "each week",
      MONTHLY: "each month",
    };
    const ok = await confirm(
      data.lateFeeEnabled
        ? {
            title: "Save the late fee?",
            description:
              "It's added to bills still unpaid after their due date, from the next daily run.",
            confirmLabel: "Save",
            variant: "default",
            details: [
              {
                label: "Fine",
                value: `₹${Number(data.lateFeeAmount || 0).toLocaleString("en-IN")} ${every[data.lateFeeFrequency] ?? ""} it's late`,
              },
              {
                label: "Most per bill",
                value: data.maxLateFeeCap
                  ? `₹${Number(data.maxLateFeeCap).toLocaleString("en-IN")}`
                  : "No limit",
              },
            ],
          }
        : {
            title: "Turn off late fees?",
            description:
              "No new fines are added. Fines already on bills stay until they're paid or waived.",
            confirmLabel: "Turn off",
          },
    );
    if (!ok) return;
    try {
      const res = await saveLateFeeSettings({
        ...data,
        lateFeeAmount: data.lateFeeAmount
          ? Number(data.lateFeeAmount)
          : undefined,
        // Blank removes the cap.
        maxLateFeeCap: data.maxLateFeeCap ? Number(data.maxLateFeeCap) : null,
      });
      if (res.error) toast.error(res.error);
      else
        toast.success(
          data.lateFeeEnabled ? "Late fee saved" : "Late fee turned off",
        );
    } catch {
      toast.error("Couldn't save the late fee. Try again.");
    }
  };

  return (
    <div className="grid max-w-3xl gap-6">
      <Card
        icon={CalendarClock}
        title="Make bills automatically"
        description="Each month's bills are made on the 1st and due on the 10th, from the fee plan. A month already billed by hand is skipped."
        action={
          <Switch
            label="Make bills automatically"
            checked={auto}
            onChange={onAutoChange}
            disabled={!canEdit || savingAuto}
          />
        }
      />

      <Card
        icon={Wallet}
        title="Part payments"
        description="Whether parents can pay part of a bill and the rest later."
      >
        <form onSubmit={policyForm.handleSubmit(onPolicySubmit)}>
          <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
            <div className="grid gap-2 sm:grid-cols-2">
              {[
                {
                  value: "ALLOW_PARTIAL",
                  title: "Allow part payments",
                  text: "The balance stays due on the bill until it's paid.",
                },
                {
                  value: "FULL_ONLY",
                  title: "Full amount only",
                  text: "Each month's bill must be paid in one go.",
                },
              ].map((o) => (
                <label
                  key={o.value}
                  className={cn(
                    "flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors",
                    mode === o.value
                      ? "border-violet-500 bg-violet-50/60 ring-1 ring-violet-500/30 dark:bg-violet-950/30"
                      : "hover:bg-muted/40",
                  )}
                >
                  <input
                    type="radio"
                    value={o.value}
                    {...policyForm.register("feePaymentMode")}
                    className="mt-1 accent-violet-600"
                  />
                  <span>
                    <span className="block text-sm font-medium">{o.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {o.text}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {mode === "ALLOW_PARTIAL" && (
              <FormField
                label="Smallest part payment (% of the month's bill)"
                htmlFor="min-part-payment"
                description="0 allows any amount. When less than this is left, the rest must be paid in full."
              >
                <input
                  id="min-part-payment"
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  {...policyForm.register("minPartialPaymentPercentage")}
                  className={cn(inputCls, "max-w-[8rem]")}
                />
              </FormField>
            )}
            {canEdit && (
              <button
                type="submit"
                disabled={policyForm.formState.isSubmitting}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
              >
                {policyForm.formState.isSubmitting && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Save
              </button>
            )}
          </fieldset>
        </form>
      </Card>

      <Card
        icon={Clock}
        title="Late fee"
        description="A fine added to bills still unpaid after the due date."
      >
        <form onSubmit={lateFeeForm.handleSubmit(onLateFeeSubmit)}>
          <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
            <label className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 p-3">
              <span className="text-sm font-medium">Charge a late fee</span>
              <input
                type="checkbox"
                {...lateFeeForm.register("lateFeeEnabled")}
                className="h-4 w-4 accent-violet-600"
              />
            </label>
            {lateOn && (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <FormField
                    label="Fine (₹)"
                    htmlFor="late-fee-amount"
                    required
                  >
                    <input
                      id="late-fee-amount"
                      type="number"
                      min={0}
                      placeholder="e.g. 100"
                      {...lateFeeForm.register("lateFeeAmount")}
                      className={inputCls}
                    />
                  </FormField>
                  <FormField
                    label="Charged"
                    htmlFor="late-fee-frequency"
                    required
                  >
                    <select
                      id="late-fee-frequency"
                      {...lateFeeForm.register("lateFeeFrequency")}
                      className={selectCls}
                    >
                      <option value="MONTHLY">Each month it's late</option>
                      <option value="WEEKLY">Each week it's late</option>
                      <option value="DAILY">Each day it's late</option>
                    </select>
                  </FormField>
                  <FormField
                    label="Most fine per bill (₹)"
                    htmlFor="late-fee-cap"
                  >
                    <input
                      id="late-fee-cap"
                      type="number"
                      min={1}
                      placeholder="No limit"
                      {...lateFeeForm.register("maxLateFeeCap")}
                      className={inputCls}
                    />
                  </FormField>
                </div>
                <p className="text-xs text-muted-foreground">
                  Fines stop growing after 3 months, 5 weeks or 30 days late,
                  and never come to more than half of the bill.
                </p>
              </div>
            )}
            {canEdit && (
              <button
                type="submit"
                disabled={lateFeeForm.formState.isSubmitting}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
              >
                {lateFeeForm.formState.isSubmitting && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Save
              </button>
            )}
          </fieldset>
        </form>
      </Card>
    </div>
  );
}
