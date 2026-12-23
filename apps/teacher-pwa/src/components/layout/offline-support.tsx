"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Kori } from "@schoolos/ui";
import { QUEUE_EVENT, flushQueue, readQueue } from "@/lib/attendance-queue";

const saves = (n: number) => `${n} attendance save${n === 1 ? "" : "s"}`;

/**
 * Registers the service worker and sends attendance saved on this phone
 * whenever the app opens or comes back online (U8).
 */
export function OfflineSupport() {
  const [waiting, setWaiting] = useState(0);
  const [online, setOnline] = useState(true);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // The app still works online without it.
      });
    }

    let flushing = false;
    const refresh = () => setWaiting(readQueue().length);
    const goOffline = () => setOnline(false);
    const flush = async () => {
      setOnline(navigator.onLine);
      if (flushing || !navigator.onLine || readQueue().length === 0) return;
      flushing = true;
      setSending(true);
      try {
        const { sent, refused } = await flushQueue();
        if (sent.length) {
          toast.success(`Sent attendance saved offline: ${sent.join(", ")}`);
        }
        for (const r of refused) {
          toast.error(`Attendance for ${r.label} wasn't saved: ${r.error}`, {
            duration: 10000,
          });
        }
      } finally {
        flushing = false;
        setSending(false);
        refresh();
      }
    };

    refresh();
    flush();
    window.addEventListener("online", flush);
    window.addEventListener("offline", goOffline);
    window.addEventListener(QUEUE_EVENT, refresh);
    return () => {
      window.removeEventListener("online", flush);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener(QUEUE_EVENT, refresh);
    };
  }, []);

  if (waiting === 0) return null;
  // Saves can also wait while online: a server error or a signed-out phone
  // keeps them for the next try, which happens when the app opens again.
  const [title, detail] = sending
    ? [`Sending ${saves(waiting)}…`, "Keep the app open for a moment."]
    : !online
      ? [
          "You're offline.",
          `${saves(waiting)} ${waiting === 1 ? "is" : "are"} safe on this phone. I'll send ${waiting === 1 ? "it" : "them"} when you're back online.`,
        ]
      : [
          `${saves(waiting)} not sent yet.`,
          `${waiting === 1 ? "It's" : "They're"} safe on this phone. I'll try again next time you open Kora.`,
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
