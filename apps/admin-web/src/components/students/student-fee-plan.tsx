"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Bus, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { formatCurrency } from "@schoolos/utils";
import { useConfirm } from "@/components/ui/use-confirm";
import {
  getStudentFeePlan,
  removeConcession,
  type StudentFeePlan,
} from "@/lib/actions/fee-plan";
import {
  describeConcession,
  frequencyLabel,
  perLabel,
  planTotals,
} from "@/lib/fees/fee-plan";
import {
  ConcessionDialog,
  type ExistingConcession,
} from "@/components/fees/concession-dialog";

/** What one student pays this year, and the concessions behind it. */
export function StudentFeePlanPanel({
  student,
  canEdit = false,
}: Readonly<{
  student: {
    id: string;
    name: string;
    classId: string;
    rollNumber?: string | null;
  };
  canEdit?: boolean;
}>) {
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [plan, setPlan] = useState<StudentFeePlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{
    open: boolean;
    existing: ExistingConcession | null;
  }>({
    open: false,
    existing: null,
  });

  const load = useCallback(async () => {
    try {
      const res = await getStudentFeePlan(student.id);
      if ("error" in res)
        setError(
          res.error.startsWith("Forbidden")
            ? "Only staff with access to fees can see this."
            : res.error,
        );
      else {
        setPlan(res);
        setError(null);
      }
    } catch {
      setError("Couldn't load this student's fees.");
    }
  }, [student.id]);

  useEffect(() => {
    setPlan(null);
    load();
  }, [load]);

  if (error) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">{error}</p>
    );
  }
  if (!plan) {
    return (
      <div className="flex justify-center py-10">
        <Loader2
          className="h-5 w-5 animate-spin text-muted-foreground"
          aria-label="Loading"
        />
      </div>
    );
  }
  if (!plan.session) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        No current academic year is set, so there are no fees yet.
      </p>
    );
  }

  const totals = planTotals(
    plan.lines.map((l) => ({ frequency: l.frequency, amount: l.amount })),
  );
  const concessionFor = (componentId: string) =>
    plan.concessions.find((c) => c.componentId === componentId);

  const remove = async (id: string, name: string) => {
    const ok = await confirm({
      title: "Remove this concession?",
      description: `${student.name} will pay the class amount for ${name} from the next bill.`,
      confirmLabel: "Remove",
      variant: "danger",
    });
    if (!ok) return;
    const res = await removeConcession(id);
    if (res.error) toast.error(res.error);
    else {
      toast.success("Concession removed");
      load();
    }
  };

  return (
    <div className="space-y-4 py-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">
            {plan.className} fees, {plan.session.name}
          </p>
          <p className="text-xs text-muted-foreground">
            What {student.name.split(" ")[0]} is billed, with concessions
            applied.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => setDialog({ open: true, existing: null })}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium hover:bg-muted"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Add concession
          </button>
        )}
      </div>

      {!plan.hasPlan && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          {plan.className} has no fees set for {plan.session.name}.{" "}
          {canEdit && (
            <Link href="/fees?tab=plan" className="font-medium underline">
              Set them in Fee Plan
            </Link>
          )}
        </p>
      )}

      {plan.lines.length > 0 && (
        <div className="relative overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/40 text-left">
                <th scope="col" className="px-3 py-2 font-semibold">
                  Fee
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Class pays
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Concession
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Pays
                </th>
                {canEdit && (
                  <th scope="col" className="px-2 py-2">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {plan.lines.map((line) => {
                const c = line.isTransport
                  ? null
                  : concessionFor(line.componentId);
                return (
                  <tr
                    key={line.componentId}
                    className="border-b last:border-b-0"
                  >
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5 font-medium">
                        {line.isTransport && (
                          <Bus
                            className="h-3.5 w-3.5 text-muted-foreground"
                            aria-hidden
                          />
                        )}
                        {line.name}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {line.isTransport && line.classAmount === null
                          ? "Stop fare from Transport"
                          : frequencyLabel(line.frequency)}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                      {line.classAmount === null
                        ? "–"
                        : formatCurrency(line.classAmount)}
                    </td>
                    <td className="px-3 py-2">
                      {c ? (
                        <>
                          <div>{describeConcession(c, formatCurrency)}</div>
                          {c.note && (
                            <div className="text-xs text-muted-foreground">
                              {c.note}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="text-muted-foreground">–</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums">
                      {formatCurrency(line.amount)}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {perLabel(line.frequency)}
                      </span>
                    </td>
                    {canEdit && (
                      <td className="px-2 py-2">
                        {c && (
                          <div className="flex justify-end gap-0.5">
                            <button
                              type="button"
                              aria-label={`Edit concession on ${line.name}`}
                              onClick={() =>
                                setDialog({
                                  open: true,
                                  existing: {
                                    componentId: c.componentId,
                                    isExempt: c.isExempt,
                                    discountAmount: c.discountAmount,
                                    amount: c.amount,
                                    note: c.note,
                                  },
                                })
                              }
                              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove concession on ${line.name}`}
                              onClick={() => remove(c.id, line.name)}
                              className="rounded-md p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-muted/30">
                <td className="px-3 py-2 font-semibold" colSpan={3}>
                  Each month
                </td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">
                  {formatCurrency(totals.monthly)}
                </td>
                {canEdit && <td />}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Fees billed every few months or once a year come on top in the months
        they&apos;re due. Changes apply to bills made from now on.
      </p>

      {canEdit && (
        <ConcessionDialog
          open={dialog.open}
          onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
          sessionId={plan.session.id}
          sessionName={plan.session.name}
          student={{
            id: student.id,
            name: student.name,
            rollNumber: student.rollNumber,
            classId: student.classId,
            className: plan.className,
          }}
          heads={plan.heads}
          classAmount={(_classId, headId) =>
            plan.heads.find((h) => h.id === headId)?.classAmount ?? null
          }
          existing={dialog.existing}
          onSaved={load}
        />
      )}
      {confirmDialog}
    </div>
  );
}
