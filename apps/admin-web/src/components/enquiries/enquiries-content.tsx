"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  Check,
  Loader2,
  Mail,
  Phone,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Kori } from "@schoolos/ui";
import { cn } from "@schoolos/utils";
import { WhatsAppIcon } from "@/components/landing/whatsapp-icon";
import { useConfirmAction } from "@/components/ui/confirm-provider";
import { deleteEnquiry, setEnquiryContacted } from "@/lib/actions/enquiries";
import type { EnquiryRow } from "@/lib/enquiries";

const FILTERS = [
  { id: "new", label: "New" },
  { id: "contacted", label: "Contacted" },
  { id: "all", label: "All" },
] as const;
type Filter = (typeof FILTERS)[number]["id"];

const NOTHING_HERE: Record<Filter, string> = {
  new: "No new enquiries",
  contacted: "Nobody is marked as contacted yet",
  all: "No enquiries yet",
};

const linkClass =
  "inline-flex items-center gap-1.5 rounded-md py-0.5 text-sm text-foreground underline-offset-4 hover:underline";

export function EnquiriesContent({
  enquiries,
}: Readonly<{ enquiries: EnquiryRow[] }>) {
  const router = useRouter();
  const confirm = useConfirmAction();
  const [filter, setFilter] = useState<Filter>("new");
  const [busyId, setBusyId] = useState<string | null>(null);

  const matches = (e: EnquiryRow, f: Filter) =>
    f === "all" || e.contacted === (f === "contacted");
  const shown = enquiries.filter((e) => matches(e, filter));

  const run = async (
    id: string,
    action: () => Promise<{ error?: string }>,
    done: string,
  ) => {
    setBusyId(id);
    try {
      const result = await action();
      if (result.error) toast.error(result.error);
      else {
        toast.success(done);
        router.refresh();
      }
    } catch {
      toast.error("That didn't work. Check your internet and try again.");
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (e: EnquiryRow) => {
    const ok = await confirm({
      title: "Delete this enquiry?",
      description: `${e.name}'s details and message will be gone for good.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (ok) await run(e.id, () => deleteEnquiry(e.id), "Enquiry deleted");
  };

  return (
    <div className="w-full space-y-5 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-bold">Enquiries</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Schools that filled in the &ldquo;Book a demo&rdquo; form on the
          website
        </p>
      </div>

      <div
        role="group"
        aria-label="Show"
        className="inline-flex items-center rounded-lg border bg-muted/50 p-0.5 text-sm"
      >
        {FILTERS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className={cn(
              "rounded-md px-3 py-1.5 transition-colors",
              filter === id
                ? "bg-background font-semibold text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}{" "}
            <span className="tabular-nums">
              {enquiries.filter((e) => matches(e, id)).length}
            </span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border bg-card px-6 py-16 text-center">
          <Kori pose="sleeping" width={128} className="mb-3" />
          <p className="text-sm font-semibold">{NOTHING_HERE[filter]}</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            When someone sends the form at koraschools.in/demo, their details
            appear here.
          </p>
        </div>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {shown.map((e) => {
            const place = [
              e.city,
              e.studentCount &&
                `${e.studentCount.toLocaleString("en-IN")} students`,
            ].filter(Boolean);
            const busy = busyId === e.id;
            return (
              <li
                key={e.id}
                aria-label={e.schoolName}
                className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-start lg:justify-between lg:gap-8"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <h2 className="break-words text-base font-semibold">
                      {e.schoolName}
                    </h2>
                    {!e.contacted && (
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-700 dark:bg-violet-900/50 dark:text-violet-300">
                        New
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 break-words text-sm text-muted-foreground">
                    {[e.name, ...place].join(" · ")}
                  </p>
                  {e.message && (
                    <p className="mt-3 max-w-[70ch] whitespace-pre-wrap break-words text-sm leading-relaxed">
                      {e.message}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5">
                    <a href={e.telHref} className={linkClass}>
                      <Phone
                        className="h-4 w-4 text-muted-foreground"
                        aria-hidden
                      />
                      {e.phone}
                    </a>
                    {e.whatsappHref && (
                      <a
                        href={e.whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`WhatsApp ${e.name}`}
                        className={linkClass}
                      >
                        <WhatsAppIcon className="h-4 w-4 text-muted-foreground" />
                        WhatsApp
                      </a>
                    )}
                    {e.email && (
                      <a
                        href={`mailto:${e.email}`}
                        className={cn(linkClass, "min-w-0 break-all")}
                      >
                        <Mail
                          className="h-4 w-4 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                        {e.email}
                      </a>
                    )}
                    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                      <CalendarDays className="h-4 w-4" aria-hidden />
                      {e.receivedAt}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      run(
                        e.id,
                        () => setEnquiryContacted(e.id, !e.contacted),
                        e.contacted
                          ? "Moved back to New"
                          : "Marked as contacted",
                      )
                    }
                    className={cn(
                      "flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-sm font-medium transition-colors disabled:opacity-60",
                      e.contacted
                        ? "border bg-card hover:bg-muted"
                        : "bg-violet-600 text-white hover:bg-violet-700",
                    )}
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    ) : e.contacted ? (
                      <RotateCcw className="h-4 w-4" aria-hidden />
                    ) : (
                      <Check className="h-4 w-4" aria-hidden />
                    )}
                    {e.contacted ? "Move back to New" : "Mark as contacted"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => remove(e)}
                    aria-label={`Delete the enquiry from ${e.schoolName}`}
                    title="Delete"
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-60 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
