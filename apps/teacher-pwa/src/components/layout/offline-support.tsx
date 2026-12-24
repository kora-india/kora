"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { Kori } from "@schoolos/ui";
import { QUEUE_EVENT, flushQueue, readQueue } from "@/lib/attendance-queue";
import {
  MARKS_QUEUE_EVENT,
  flushMarksQueue,
  readMarksQueue,
} from "@/lib/marks-queue";

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** "2 attendance saves and 1 marksheet". */
const describe = (attendance: number, marks: number) =>
  [
    attendance > 0
      ? plural(attendance, "attendance save", "attendance saves")
      : null,
    marks > 0 ? plural(marks, "marksheet", "marksheets") : null,
  ]
    .filter(Boolean)
    .join(" and ");

/**
 * Registers the service worker and sends attendance and marks saved on this
 * phone whenever the app opens or comes back online (U8).
 */
export function OfflineSupport() {
  const [waiting, setWaiting] = useState({ attendance: 0, marks: 0 });
  const [online, setOnline] = useState(true);
  const [sending, setSending] = useState(false);
  const flushRef = useRef<() => void>(() => {});
  const pathname = usePathname();

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // The app still works online without it.
      });
    }

    let flushing = false;
    const refresh = () =>
      setWaiting({
        attendance: readQueue().length,
        marks: readMarksQueue().length,
      });
    const goOffline = () => setOnline(false);
    const flush = async () => {
      setOnline(navigator.onLine);
      if (
        flushing ||
        !navigator.onLine ||
        readQueue().length + readMarksQueue().length === 0
      ) {
        return;
      }
      flushing = true;
      setSending(true);
      try {
        const attendance = await flushQueue();
        if (attendance.sent.length) {
          toast.success(
            `Sent attendance saved offline: ${attendance.sent.join(", ")}`,
          );
        }
        for (const r of attendance.refused) {
          toast.error(`Attendance for ${r.label} wasn't saved: ${r.error}`, {
            duration: 10000,
          });
        }
        const marks = await flushMarksQueue();
        if (marks.sent.length) {
          toast.success(`Sent marks saved offline: ${marks.sent.join(", ")}`);
        }
        for (const r of marks.refused) {
          toast.error(`Marks for ${r.label} weren't saved: ${r.error}`, {
            duration: 10000,
          });
        }
      } finally {
        flushing = false;
        setSending(false);
        refresh();
      }
    };

    // Back in the app (a PWA is often resumed, not reopened): try again.
    const onVisible = () => {
      if (document.visibilityState === "visible") flush();
    };

    flushRef.current = flush;
    refresh();
    flush();
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("offline", goOffline);
    window.addEventListener(QUEUE_EVENT, refresh);
    window.addEventListener(MARKS_QUEUE_EVENT, refresh);
    return () => {
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener(QUEUE_EVENT, refresh);
      window.removeEventListener(MARKS_QUEUE_EVENT, refresh);
    };
  }, []);

  // A new screen is a fresh chance to send, e.g. right after signing in
  // again: the layout, and so this banner, stays mounted.
  useEffect(() => {
    if (!pathname.startsWith("/login")) flushRef.current();
  }, [pathname]);

  const total = waiting.attendance + waiting.marks;
  if (total === 0) return null;
  const what = describe(waiting.attendance, waiting.marks);
  // Saves can also wait while online: a server error or a signed-out phone
  // keeps them for the next try: on a new screen or when the app returns.
  const [title, detail] = sending
    ? [`Sending ${what}…`, "Keep the app open for a moment."]
    : !online
      ? [
          "You're offline.",
          `${what} ${total === 1 ? "is" : "are"} safe on this phone. I'll send ${total === 1 ? "it" : "them"} when you're back online.`,
        ]
      : [
          `${what} not sent yet.`,
          `${total === 1 ? "It's" : "They're"} safe on this phone. I'll keep trying as you use Kora.`,
        ];
  return (
    <div className="fixed bottom-20 inset-x-0 z-40 flex justify-center px-4 pointer-events-none">
      <div
        role="status"
        className="flex items-center gap-2 w-full max-w-sm rounded-2xl border bg-card text-card-foreground py-1.5 pl-1 pr-4 shadow-lg"
      >
        <Kori pose={sending ? "sending" : "offline"} width={72} />
        <p className="text-xs leading-snug">
          <span className="font-semibold">{title}</span>{" "}
          <span className="text-muted-foreground">{detail}</span>
        </p>
      </div>
    </div>
  );
}
