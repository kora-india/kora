/**
 * Marks saves waiting on this phone, as lib/attendance-queue.ts does for
 * attendance. A save that can't reach the server (offline, a network error
 * or a server error) is kept and sent when the app is back online. Saves the
 * server refuses (results published, someone else changed the marks) are
 * not kept: retrying won't help, and the teacher is told why.
 */

import type { SendResult } from "@/lib/attendance-queue";

export interface MarksPayload {
  examSubjectId: string;
  sectionId: string;
  /** When the sheet was loaded, so a save can't overwrite newer marks. */
  since: string;
  entries: {
    studentId: string;
    marksObtained: number | null;
    isAbsent: boolean;
  }[];
}

export interface QueuedMarks extends MarksPayload {
  /** "Mathematics, Class 4 A", for messages. */
  label: string;
  queuedAt: number;
}

const KEY = "kora:marks-queue";
export const MARKS_QUEUE_EVENT = "kora:marks-queue";

/**
 * Fired when the app has sent a waiting save (with the server's new
 * loadedAt) or given up on it (without), so an open sheet can catch up.
 */
export const MARKS_SETTLED_EVENT = "kora:marks-settled";
export interface MarksSettled {
  examSubjectId: string;
  sectionId: string;
  loadedAt?: string;
}

const sameSheet = (
  a: Pick<MarksPayload, "examSubjectId" | "sectionId">,
  b: Pick<MarksPayload, "examSubjectId" | "sectionId">,
) => a.examSubjectId === b.examSubjectId && a.sectionId === b.sectionId;

export function readMarksQueue(): QueuedMarks[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as QueuedMarks[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(queue: QueuedMarks[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(queue));
  } catch {
    // Storage full or blocked; nothing more we can do on this device.
  }
  window.dispatchEvent(new Event(MARKS_QUEUE_EVENT));
}

/**
 * Keeps a save for later. A newer save for the same sheet replaces it, its
 * marks laid over the older ones, and keeps the older `since`.
 */
export function enqueueMarks(entry: QueuedMarks) {
  const queue = readMarksQueue();
  const older = queue.find((q) => sameSheet(q, entry));
  const merged: QueuedMarks = older
    ? {
        ...entry,
        since: older.since,
        entries: [
          ...older.entries.filter(
            (o) => !entry.entries.some((e) => e.studentId === o.studentId),
          ),
          ...entry.entries,
        ],
      }
    : entry;
  writeQueue([...queue.filter((q) => !sameSheet(q, entry)), merged]);
}

export function findQueuedMarks(
  sheet: Pick<MarksPayload, "examSubjectId" | "sectionId">,
) {
  return readMarksQueue().find((q) => sameSheet(q, sheet));
}

/** Forgets a sheet's waiting save, once a newer save sent its marks. */
export function dropQueuedMarks(
  sheet: Pick<MarksPayload, "examSubjectId" | "sectionId">,
) {
  writeQueue(readMarksQueue().filter((q) => !sameSheet(q, sheet)));
}

export type MarksSendResult =
  | { ok: true; loadedAt: string }
  | Extract<SendResult, { ok: false }>;

export async function sendMarks(
  payload: MarksPayload,
): Promise<MarksSendResult> {
  let res: Response;
  try {
    res = await fetch("/api/marks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, retry: true, error: "No connection" };
  }
  // A redirect means the session ended and the request landed on another
  // page; it was not saved. Keep it for after sign-in.
  if (res.redirected) return { ok: false, retry: true, error: "Signed out" };
  const body = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true, loadedAt: body.loadedAt };
  const error = body.error || `Server error (${res.status})`;
  // Signed out (401) or a server fault (5xx) can succeed later; a refused
  // save (other 4xx) won't.
  const retry = res.status === 401 || res.status >= 500;
  return { ok: false, retry, error };
}

/** Sends every waiting save; returns what was sent and what was refused. */
export async function flushMarksQueue() {
  const sent: string[] = [];
  const refused: { label: string; error: string }[] = [];
  for (const entry of readMarksQueue()) {
    const { label, queuedAt, ...payload } = entry;
    const result = await sendMarks(payload);
    if (result.ok) sent.push(label);
    else if (!result.retry) refused.push({ label, error: result.error });
    else continue;
    // Only this save: one queued for the same sheet while it was sending
    // stays. It was typed on top of this one, so once this one is saved it
    // must not read as "someone else changed the marks".
    const rest = readMarksQueue().filter(
      (q) => !(sameSheet(q, entry) && q.queuedAt === queuedAt),
    );
    writeQueue(
      result.ok
        ? rest.map((q) =>
            sameSheet(q, entry) ? { ...q, since: result.loadedAt } : q,
          )
        : rest,
    );
    window.dispatchEvent(
      new CustomEvent<MarksSettled>(MARKS_SETTLED_EVENT, {
        detail: {
          examSubjectId: entry.examSubjectId,
          sectionId: entry.sectionId,
          loadedAt: result.ok ? result.loadedAt : undefined,
        },
      }),
    );
  }
  return { sent, refused };
}
