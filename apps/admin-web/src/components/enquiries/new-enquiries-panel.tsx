import Link from "next/link";
import { ArrowRight, Inbox } from "lucide-react";
import type { EnquiryRow } from "@/lib/enquiries";

/** On the super admin's dashboard: who is waiting for a call. */
export function NewEnquiriesPanel({
  count,
  latest,
}: Readonly<{ count: number; latest: EnquiryRow[] }>) {
  return (
    <section
      aria-labelledby="new-enquiries-heading"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <div className="flex items-center justify-between gap-4 p-4">
        <div>
          <h2
            id="new-enquiries-heading"
            className="flex items-center gap-2 text-sm font-semibold"
          >
            <Inbox className="h-4 w-4 text-violet-600" aria-hidden />
            New enquiries
            {count > 0 && (
              <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-violet-700 dark:bg-violet-900/50 dark:text-violet-300">
                {count}
              </span>
            )}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {count > 0
              ? "Schools that asked for a demo and haven't been contacted yet"
              : "Nobody is waiting. New “Book a demo” forms from the website appear here."}
          </p>
        </div>
        <Link
          href="/enquiries"
          className="flex shrink-0 items-center gap-1 text-xs font-medium text-violet-600 hover:underline dark:text-violet-400"
        >
          View all <ArrowRight className="h-3 w-3" aria-hidden />
        </Link>
      </div>
      {latest.length > 0 && (
        <ul className="divide-y border-t">
          {latest.map((e) => (
            <li
              key={e.id}
              className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-6"
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{e.schoolName}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {[e.name, e.city].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-4 text-xs">
                <span className="text-muted-foreground">{e.receivedAt}</span>
                <a
                  href={e.telHref}
                  className="text-sm font-medium tabular-nums underline-offset-4 hover:underline"
                >
                  {e.phone}
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
