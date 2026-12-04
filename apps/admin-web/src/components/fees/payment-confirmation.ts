import { formatCurrency } from "@schoolos/utils";
import { paymentMethodLabel } from "@/lib/payment-methods";
import type { ConfirmOptions } from "@/components/ui/use-confirm";

/** "Record ₹3,300 from Aman Kumar?" with what it's for, before a payment is saved. */
export function paymentConfirmation({
  studentName,
  total,
  method,
  reference,
  months,
  advance,
}: {
  studentName: string;
  total: number;
  method: string;
  reference?: string;
  /** The bills it pays, e.g. ["October 2026", "November 2026"]. */
  months: string[];
  /** Kept as advance for later bills. */
  advance?: number;
}): ConfirmOptions {
  const details = [
    { label: "Student", value: studentName },
    { label: "Amount", value: formatCurrency(total) },
    { label: "Paid by", value: paymentMethodLabel(method) },
  ];
  if (reference?.trim())
    details.push({ label: "Reference", value: reference.trim() });
  if (months.length > 0)
    details.push({ label: "For", value: months.join(", ") });
  if (advance && advance > 0)
    details.push({ label: "Kept as advance", value: formatCurrency(advance) });
  return {
    title: "Record this payment?",
    description:
      "A receipt is made straight away. A recorded payment can't be deleted, only corrected with another entry.",
    confirmLabel: "Record payment",
    variant: "default",
    details,
  };
}
