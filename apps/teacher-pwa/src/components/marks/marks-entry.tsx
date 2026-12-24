"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle,
  CloudOff,
  Lock,
  Send,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { isInvalidMark } from "@schoolos/utils";
import { DoneChip, KoriDone } from "@/components/layout/kori-done";
import {
  MARKS_SETTLED_EVENT,
  enqueueMarks,
  dropQueuedMarks,
  findQueuedMarks,
  sendMarks,
  type MarksPayload,
  type MarksSettled,
} from "@/lib/marks-queue";

interface Row {
  /** What the teacher typed; blank is "not entered". */
  value: string;
  isAbsent: boolean;
}
type Rows = Record<string, Row>;

interface MarksEntryProps {
  examSubjectId: string;
  sectionId: string;
  subjectName: string;
  examName: string;
  className: string;
  sectionName: string;
  maxMarks: number;
  isPublished: boolean;
  students: { id: string; name: string; rollNumber: string }[];
  existing: Record<string, { marksObtained: number | null; isAbsent: boolean }>;
  /** When the server read these marks; sent with the save. */
  loadedAt: string;
  backHref: string;
}

const isEntered = (r: Row) => r.isAbsent || r.value.trim() !== "";
const sameRow = (a: Row, b: Row) =>
  a.isAbsent === b.isAbsent && a.value.trim() === b.value.trim();
/** Every student has a mark or is marked absent. */
const isComplete = (rows: Rows) => {
  const all = Object.values(rows);
  return all.length > 0 && all.every(isEntered);
};

export function MarksEntry({
  examSubjectId,
  sectionId,
  subjectName,
  examName,
  className,
  sectionName,
  maxMarks,
  isPublished,
  students,
  existing,
  loadedAt,
  backHref,
}: Readonly<MarksEntryProps>) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const sheet = { examSubjectId, sectionId };
  const label = `${subjectName}, ${className} ${sectionName}`;

  const fromServer = useMemo(() => {
    const rows: Rows = {};
    for (const s of students) {
      const m = existing[s.id];
      rows[s.id] = {
        value: m?.marksObtained == null ? "" : String(m.marksObtained),
        isAbsent: m?.isAbsent ?? false,
      };
    }
    return rows;
  }, [students, existing]);

  // What the server has; a save sends every row that differs from it.
  const [saved, setSaved] = useState<Rows>(fromServer);
  // What's safe, on the server or waiting on this phone.
  const [kept, setKept] = useState<Rows>(fromServer);
  const [rows, setRows] = useState<Rows>(fromServer);
  const [since, setSince] = useState(loadedAt);
  const [queuedHere, setQueuedHere] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [done, setDone] = useState<{ marked: number; absent: number } | null>(
    null,
  );
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const keptRef = useRef(kept);
  useEffect(() => {
    keptRef.current = kept;
  }, [kept]);

  // Marks saved on this phone earlier show as typed, and are sent with the
  // next save. When the app sends them itself (back online), the sheet takes
  // them as saved and keeps anything typed since; if the server refused
  // them, the sheet reloads to show what the server has.
  useEffect(() => {
    const queued = findQueuedMarks(sheet);
    if (queued) {
      setQueuedHere(true);
      const apply = (prev: Rows) => {
        const next = { ...prev };
        for (const e of queued.entries) {
          if (!next[e.studentId]) continue;
          next[e.studentId] = {
            value: e.marksObtained == null ? "" : String(e.marksObtained),
            isAbsent: e.isAbsent,
          };
        }
        return next;
      };
      setRows(apply);
      setKept(apply);
    }
    const onSettled = (e: Event) => {
      const { detail } = e as CustomEvent<MarksSettled>;
      if (
        detail.examSubjectId !== examSubjectId ||
        detail.sectionId !== sectionId
      ) {
        return;
      }
      if (!detail.loadedAt) {
        router.refresh();
        return;
      }
      setSince(detail.loadedAt);
      if (!findQueuedMarks(sheet)) {
        setSaved(keptRef.current);
        setQueuedHere(false);
      }
    };
    window.addEventListener(MARKS_SETTLED_EVENT, onSettled);
    return () => window.removeEventListener(MARKS_SETTLED_EVENT, onSettled);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examSubjectId, sectionId]);

  const ids = students.map((s) => s.id);
  const invalidIds = ids.filter(
    (id) => !rows[id].isAbsent && isInvalidMark(rows[id].value, maxMarks),
  );
  const toSend = ids.filter((id) => !sameRow(rows[id], saved[id]));
  const unkept = ids.filter((id) => !sameRow(rows[id], kept[id]));
  const entered = ids.filter((id) => isEntered(rows[id])).length;
  const pct = ids.length > 0 ? Math.round((entered / ids.length) * 100) : 0;
  const busy = isSending || isPending;

  // Warn before leaving with marks that aren't saved anywhere yet.
  useEffect(() => {
    if (unkept.length === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unkept.length]);

  const setRow = (id: string, row: Partial<Row>) =>
    setRows((prev) => ({ ...prev, [id]: { ...prev[id], ...row } }));

  const handleSave = async () => {
    if (invalidIds.length > 0) {
      toast.error(
        `Fix ${invalidIds.length} mark${invalidIds.length === 1 ? "" : "s"} first. Marks go from 0 to ${maxMarks}.`,
      );
      inputs.current[ids.indexOf(invalidIds[0])]?.focus();
      return;
    }
    const payload: MarksPayload = {
      examSubjectId,
      sectionId,
      since,
      entries: toSend.map((id) => ({
        studentId: id,
        marksObtained:
          rows[id].isAbsent || rows[id].value.trim() === ""
            ? null
            : Number(rows[id].value),
        isAbsent: rows[id].isAbsent,
      })),
    };
    const completes = !isComplete(saved) && isComplete(rows);
    const snapshot = rows;
    const keepForLater = (reason: string) => {
      enqueueMarks({ ...payload, label, queuedAt: Date.now() });
      setKept(snapshot);
      setQueuedHere(true);
      toast.message(
        `${reason} Saved on this phone; it will be sent automatically.`,
      );
    };

    if (!navigator.onLine) {
      keepForLater("You're offline.");
      return;
    }
    setIsSending(true);
    const result = await sendMarks(payload);
    setIsSending(false);
    if (result.ok) {
      setSaved(snapshot);
      setKept(snapshot);
      setSince(result.loadedAt);
      // This save carried everything waiting on the phone for this sheet.
      if (queuedHere) {
        dropQueuedMarks(sheet);
        setQueuedHere(false);
      }
      if (completes) {
        const absent = ids.filter((id) => snapshot[id].isAbsent).length;
        setDone({ marked: ids.length - absent, absent });
        return;
      }
      toast.success(
        `Marks saved for ${payload.entries.length} student${payload.entries.length === 1 ? "" : "s"}`,
      );
    } else if (result.retry) {
      keepForLater("Couldn't reach the server.");
    } else {
      toast.error(result.error, { duration: 10000 });
    }
  };

  if (done) {
    return (
      <KoriDone
        title="Shabash! All marks are in."
        detail={`${subjectName}, ${examName}, ${className} Section ${sectionName}`}
        primary={{
          label: "Back to marks",
          busyLabel: "Opening marks...",
          busy: isPending,
          onClick: () =>
            startTransition(() => {
              router.push("/marks");
              router.refresh();
            }),
        }}
      >
        <DoneChip tone="good" icon={<CheckCircle className="w-3.5 h-3.5" />}>
          {done.marked} marked
        </DoneChip>
        {done.absent > 0 && (
          <DoneChip tone="bad" icon={<XCircle className="w-3.5 h-3.5" />}>
            {done.absent} absent
          </DoneChip>
        )}
      </KoriDone>
    );
  }

  return (
    <div className="max-w-lg mx-auto">
      <div className="sticky top-0 bg-card border-b z-10 px-4 py-3">
        <div className="flex items-center gap-3">
          <Link
            href={backHref}
            aria-label="Back"
            className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-muted transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="text-sm font-bold truncate">{subjectName}</h1>
            <p className="text-[10px] text-muted-foreground truncate">
              {examName} · {className} {sectionName} · out of {maxMarks}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs font-bold text-violet-600 tabular-nums">
              {entered}/{ids.length}
            </p>
            <p className="text-[10px] text-muted-foreground">entered</p>
          </div>
        </div>
        <div className="mt-2 h-1.5 bg-muted rounded-full overflow-hidden">
          <div
            className="h-full bg-violet-600 rounded-full transition-[width] duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <div className="px-4 pt-3">
        {isPublished ? (
          <p className="flex items-center gap-1.5 text-xs rounded-xl bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 px-3 py-2">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            Results for this exam are published, so these marks are view only.
          </p>
        ) : queuedHere ? (
          <p className="flex items-center gap-1.5 text-xs rounded-xl bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 px-3 py-2">
            <CloudOff className="w-3.5 h-3.5 shrink-0" />
            Saved on this phone, waiting to be sent.
          </p>
        ) : (
          <p className="text-xs rounded-xl bg-muted px-3 py-2 text-muted-foreground">
            Type each mark out of {maxMarks}. Tap AB if a student was absent.
          </p>
        )}
      </div>

      {students.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          No students in this section.
        </p>
      ) : (
        <ul className="divide-y mt-2">
          {students.map((student, i) => {
            const row = rows[student.id];
            const invalid = !row.isAbsent && isInvalidMark(row.value, maxMarks);
            const inputId = `mark-${student.id}`;
            return (
              <li
                key={student.id}
                className={`flex items-center gap-3 px-4 py-3 ${row.isAbsent ? "bg-red-50/50 dark:bg-red-950/20" : ""}`}
              >
                <div className="flex-1 min-w-0">
                  <label
                    htmlFor={inputId}
                    className="block text-sm font-medium truncate"
                  >
                    {student.name}
                  </label>
                  <p
                    className={`text-[10px] ${invalid ? "text-red-600 dark:text-red-400 font-semibold" : "text-muted-foreground"}`}
                  >
                    {invalid
                      ? `Must be 0 to ${maxMarks}`
                      : `Roll #${student.rollNumber}${row.isAbsent ? " · absent" : isEntered(row) ? "" : " · not entered"}`}
                  </p>
                </div>
                <input
                  id={inputId}
                  ref={(el) => {
                    inputs.current[i] = el;
                  }}
                  inputMode="decimal"
                  enterKeyHint={i === students.length - 1 ? "done" : "next"}
                  autoComplete="off"
                  disabled={isPublished || row.isAbsent}
                  value={row.isAbsent ? "" : row.value}
                  placeholder={row.isAbsent ? "AB" : "–"}
                  aria-invalid={invalid}
                  onChange={(e) =>
                    setRow(student.id, {
                      value: e.target.value.replace(/[^\d.]/g, ""),
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const next = inputs.current
                        .slice(i + 1)
                        .find((el) => el && !el.disabled);
                      if (next) next.focus();
                      else e.currentTarget.blur();
                    }
                  }}
                  className={`w-20 h-11 rounded-xl border bg-background px-3 text-right text-base font-semibold tabular-nums outline-none focus:ring-2 focus:ring-violet-500 disabled:opacity-60 ${invalid ? "border-red-500 ring-1 ring-red-500" : ""}`}
                />
                <button
                  type="button"
                  onClick={() =>
                    setRow(student.id, { isAbsent: !row.isAbsent })
                  }
                  disabled={isPublished}
                  aria-pressed={row.isAbsent}
                  aria-label={`${student.name} absent`}
                  className={`w-12 h-11 rounded-xl text-xs font-bold transition-all active:scale-95 disabled:opacity-60 ${
                    row.isAbsent
                      ? "bg-red-500 text-white"
                      : "bg-muted text-muted-foreground hover:bg-red-50 dark:hover:bg-red-900/20"
                  }`}
                >
                  AB
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {!isPublished && students.length > 0 && (
        <div className="sticky bottom-20 px-4 py-4 bg-gradient-to-t from-background via-background/90 to-transparent">
          <button
            onClick={handleSave}
            disabled={busy || toSend.length === 0}
            className="w-full py-3.5 bg-violet-600 text-white rounded-2xl font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50 hover:bg-violet-700 transition-colors active:scale-[0.98] shadow-lg shadow-violet-200 dark:shadow-violet-900/50"
          >
            <Send className="w-4 h-4" />
            {busy
              ? "Saving..."
              : toSend.length > 0
                ? `Save marks (${toSend.length})`
                : "Save marks"}
          </button>
          <p
            className={`text-[10px] text-center mt-2 ${invalidIds.length > 0 ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}`}
          >
            {invalidIds.length > 0
              ? `Fix ${invalidIds.length} mark${invalidIds.length === 1 ? "" : "s"}: marks go from 0 to ${maxMarks}.`
              : ids.length - entered > 0
                ? `${ids.length - entered} student${ids.length - entered === 1 ? "" : "s"} without a mark yet`
                : "Every student has a mark."}
          </p>
        </div>
      )}
    </div>
  );
}
