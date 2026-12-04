"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { FormField, inputCls, selectCls } from "@/components/ui/form-field";
import { useConfirm } from "@/components/ui/use-confirm";
import {
  createFeeComponent,
  updateFeeComponent,
} from "@/lib/actions/fee-settings";
import { setFeeHeadActive } from "@/lib/actions/fee-plan";
import {
  FREQUENCY_OPTIONS,
  frequencyLabel,
  isLateFeeHead,
  isTransportHead,
} from "@/lib/fees/fee-plan";

export interface FeeHead {
  id: string;
  name: string;
  frequency: string;
  amount: unknown;
  isOptional?: boolean;
  isActive?: boolean;
  category?: string | null;
}

/**
 * Adds or edits a fee head (a column of the fee plan). "Amount for every
 * class" fills the column in the grid; nothing is billed until it's saved.
 */
export function FeeHeadDialog({
  open,
  onOpenChange,
  head,
  onSaved,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The head to edit; none to add one. */
  head?: FeeHead | null;
  /** After saving: the head's id, and the amount to put in every class. */
  onSaved: (headId: string, fillAmount: number | null) => void;
}>) {
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [name, setName] = useState("");
  const [frequency, setFrequency] = useState("MONTHLY");
  const [fill, setFill] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(head?.name ?? "");
    setFrequency(head?.frequency ?? "MONTHLY");
    setFill("");
    setError(null);
  }, [open, head]);

  const options = FREQUENCY_OPTIONS.some((f) => f.value === frequency)
    ? FREQUENCY_OPTIONS
    : [
        ...FREQUENCY_OPTIONS,
        { value: frequency, label: frequencyLabel(frequency) },
      ];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return setError("Give the fee head a name");
    if (isTransportHead({ name: trimmed })) {
      return setError(
        "Bus fees come from Transport: set each stop's fare there.",
      );
    }
    if (
      isLateFeeHead({ name: trimmed, category: null }) ||
      /^late fee$/i.test(trimmed)
    ) {
      return setError("Late fees are set under Rules.");
    }
    const fillAmount =
      fill.trim() === "" ? null : Number(fill.replace(/[,₹\s]/g, ""));
    if (
      fillAmount !== null &&
      (!Number.isFinite(fillAmount) || fillAmount < 0)
    ) {
      return setError("Enter the amount as a number, or leave it blank");
    }

    if (head && head.frequency !== frequency) {
      const ok = await confirm({
        title: `Bill ${trimmed} ${frequencyLabel(frequency).toLowerCase()}?`,
        description:
          "This changes it for every class, from the next bill. Bills already made stay as they are.",
        confirmLabel: "Change",
        variant: "default",
      });
      if (!ok) return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = head
        ? await updateFeeComponent(head.id, {
            name: trimmed,
            amount: Number(head.amount) || 0,
            frequency: frequency as any,
            isOptional: Boolean(head.isOptional),
          })
        : await createFeeComponent({
            name: trimmed,
            amount: fillAmount ?? 0,
            frequency: frequency as any,
            isOptional: false,
          });
      if (res.error) return setError(res.error);
      const id = head?.id ?? (res as { id?: string }).id;
      toast.success(head ? `${trimmed} updated` : `${trimmed} added`);
      onOpenChange(false);
      if (id) onSaved(id, fillAmount);
    } catch {
      setError("Couldn't save the fee head. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const stop = async () => {
    if (!head) return;
    const ok = await confirm({
      title: `Stop charging ${head.name}?`,
      description:
        "It comes off every class's fees from the next bill. Bills already made keep it, and you can start charging it again later.",
      confirmLabel: "Stop charging",
      variant: "danger",
    });
    if (!ok) return;
    setSaving(true);
    const res = await setFeeHeadActive(head.id, false);
    setSaving(false);
    if (res.error) return setError(res.error);
    toast.success(`${head.name} won't be charged from the next bill`);
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={head ? `Edit ${head.name}` : "Add a fee head"}
      description={
        head
          ? undefined
          : "A fee head is one line on the bill, like Tuition Fee or Computer Fee."
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <FormField label="Name" htmlFor="fee-head-name" required>
          <input
            id="fee-head-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Tuition Fee"
            className={inputCls}
            maxLength={100}
            autoFocus
          />
        </FormField>

        <FormField
          label="Billed"
          htmlFor="fee-head-frequency"
          required
          description={
            head && head.frequency !== frequency
              ? "This changes it for every class, from the next bill."
              : undefined
          }
        >
          <select
            id="fee-head-frequency"
            value={frequency}
            onChange={(e) => setFrequency(e.target.value)}
            className={selectCls}
          >
            {options.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </FormField>

        <FormField
          label="Amount for every class (₹)"
          htmlFor="fee-head-fill"
          description="Optional. Fills this fee in for all classes; change any class afterwards, then save the plan."
        >
          <input
            id="fee-head-fill"
            inputMode="decimal"
            value={fill}
            onChange={(e) => setFill(e.target.value)}
            placeholder="e.g. 500"
            className={inputCls}
          />
        </FormField>

        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {head ? (
            <button
              type="button"
              onClick={stop}
              disabled={saving}
              className="h-9 px-3 text-sm font-medium rounded-lg text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40 disabled:opacity-50"
            >
              Stop charging this fee
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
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
              {head ? "Save" : "Add fee head"}
            </button>
          </div>
        </div>
      </form>
      {confirmDialog}
    </Dialog>
  );
}
