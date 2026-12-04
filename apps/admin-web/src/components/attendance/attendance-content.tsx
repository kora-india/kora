"use client";

import { useConfirmAction } from "@/components/ui/confirm-provider";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  Calendar,
  Users,
  CheckCircle,
  XCircle,
  Clock,
  AlertCircle,
  Save,
  Loader2,
  Upload,
} from "lucide-react";
import { ImportAttendanceDialog } from "./import-attendance-dialog";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { useQueryState } from "@/hooks/use-query-state";
import {
  markAttendance,
  getAttendanceForClass,
} from "@/lib/actions/attendance";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";

interface Student {
  id: string;
  name: string;
  rollNumber: string;
}
interface ClassData {
  id: string;
  name: string;
  sections: { id: string; name: string }[];
}
interface TodayRecord {
  classId: string;
  status: string;
  _count: { id: number };
}

interface Props {
  /** Can bring in past attendance from a filled template. */
  canImport?: boolean;
  classes: ClassData[];
  todayRecords: TodayRecord[];
  weeklyAttendance?: {
    day: string;
    present: number;
    absent: number;
    total: number;
  }[];
  userRole: string;
  userId: string;
  assignedClassId?: string | null;
  assignedSectionId?: string | null;
  assignedClassIds?: string[];
  assignedSectionIds?: string[];
  /** False for someone who may only see attendance (attendance: view). */
  canMark?: boolean;
}

const STATUS_CONFIG = {
  PRESENT: {
    label: "Present",
    color: "bg-green-500 text-white border-green-500",
    icon: CheckCircle,
  },
  ABSENT: {
    label: "Absent",
    color: "bg-red-500 text-white border-red-500",
    icon: XCircle,
  },
  LATE: {
    label: "Late",
    color: "bg-amber-500 text-white border-amber-500",
    icon: Clock,
  },
  EXCUSED: {
    label: "Excused",
    color: "bg-blue-500 text-white border-blue-500",
    icon: AlertCircle,
  },
};

export function AttendanceContent({
  classes,
  todayRecords,
  weeklyAttendance = [],
  userRole,
  assignedClassId,
  assignedSectionId,
  assignedClassIds = [],
  assignedSectionIds = [],
  canMark = true,
  canImport = false,
}: Readonly<Props>) {
  const router = useRouter();
  // The local calendar day (toISOString would give yesterday before 05:30 IST).
  const today = new Date().toLocaleDateString("en-CA");

  const [selectedClassId, setSelectedClassId] = useQueryState(
    "classId",
    assignedClassId ?? (classes[0]?.id || ""),
  );
  const [selectedSectionId, setSelectedSectionId] = useQueryState(
    "sectionId",
    assignedSectionId ?? "",
  );
  const [selectedDate, setSelectedDate] = useQueryState("date", today);
  const [students, setStudents] = useState<Student[]>([]);
  const [attendance, setAttendance] = useState<
    Record<string, AttendanceStatus>
  >({});
  // U7: how many students already had attendance saved for the loaded day.
  const [savedCount, setSavedCount] = useState(0);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [saving, setSaving] = useState(false);
  const confirm = useConfirmAction();
  const [importOpen, setImportOpen] = useState(false);

  const isTeacher = userRole === "TEACHER";
  const teacherClassIds =
    assignedClassIds.length > 0
      ? assignedClassIds
      : assignedClassId
        ? [assignedClassId]
        : [];

  const availableClasses =
    isTeacher && teacherClassIds.length > 0
      ? classes.filter((c) => teacherClassIds.includes(c.id))
      : classes;

  const teacherSecIds =
    assignedSectionIds.length > 0
      ? assignedSectionIds
      : assignedSectionId
        ? [assignedSectionId]
        : [];

  const allSectionsForClass =
    classes.find((c) => c.id === selectedClassId)?.sections ?? [];
  const sections =
    isTeacher && teacherSecIds.length > 0
      ? allSectionsForClass.filter((s) => teacherSecIds.includes(s.id))
      : allSectionsForClass;

  const totalPresent = todayRecords
    .filter((r) => r.status === "PRESENT")
    .reduce((a, r) => a + r._count.id, 0);
  const totalAbsent = todayRecords
    .filter((r) => r.status === "ABSENT")
    .reduce((a, r) => a + r._count.id, 0);
  const totalLate = todayRecords
    .filter((r) => r.status === "LATE")
    .reduce((a, r) => a + r._count.id, 0);
  const totalExcused = todayRecords
    .filter((r) => r.status === "EXCUSED")
    .reduce((a, r) => a + r._count.id, 0);
  const total = totalPresent + totalAbsent + totalLate + totalExcused;
  const pct =
    total > 0 ? Math.round(((totalPresent + totalLate) / total) * 100) : 0;

  const loadStudents = async () => {
    if (!selectedClassId || !selectedSectionId) {
      toast.error("Select a class and section first");
      return;
    }
    setLoadingStudents(true);
    try {
      const [studentsRes, attendanceRes] = await Promise.all([
        fetch(
          `/api/students?classId=${selectedClassId}&sectionId=${selectedSectionId}`,
        ),
        getAttendanceForClass(selectedClassId, selectedSectionId, selectedDate),
      ]);

      const data = await studentsRes.json();
      const list: Student[] = data.students ?? [];
      setStudents(list);

      // U7: nobody is marked until someone marks them (an accidental save
      // used to record absent students as present). Saved records show as
      // they were saved.
      const ids = new Set(list.map((s) => s.id));
      const saved: Record<string, AttendanceStatus> = {};
      if (attendanceRes.success && attendanceRes.records) {
        attendanceRes.records.forEach((record: any) => {
          if (ids.has(record.studentId)) {
            saved[record.studentId] = record.status as AttendanceStatus;
          }
        });
      }

      setAttendance(saved);
      setSavedCount(Object.keys(saved).length);
    } catch {
      toast.error("Failed to load students");
    } finally {
      setLoadingStudents(false);
    }
  };

  const markedCount = students.filter((s) => attendance[s.id]).length;

  const markAll = (status: AttendanceStatus) => {
    setAttendance(Object.fromEntries(students.map((s) => [s.id, status])));
  };

  const saveAttendance = async () => {
    if (students.length === 0) {
      toast.error("Load students first");
      return;
    }
    const unmarked = students.filter((s) => !attendance[s.id]).length;
    if (unmarked > 0) {
      toast.error(
        `${unmarked} student${unmarked === 1 ? " is" : "s are"} not marked yet`,
      );
      return;
    }
    const count = (status: string) =>
      students.filter((s) => attendance[s.id] === status).length;
    const sectionLabel =
      `${classes.find((c) => c.id === selectedClassId)?.name ?? ""} ${
        sections.find((s) => s.id === selectedSectionId)?.name ?? ""
      }`.trim();
    const ok = await confirm({
      title: `Save attendance for ${sectionLabel}?`,
      description:
        "It replaces anything already saved for this section and day.",
      confirmLabel: "Save attendance",
      variant: "default",
      details: [
        {
          label: "Date",
          value: new Date(`${selectedDate}T00:00:00`).toLocaleDateString(
            "en-IN",
            {
              weekday: "short",
              day: "numeric",
              month: "short",
            },
          ),
        },
        { label: "Present", value: String(count("PRESENT")) },
        { label: "Absent", value: String(count("ABSENT")) },
        ...(count("LATE")
          ? [{ label: "Late", value: String(count("LATE")) }]
          : []),
        ...(count("EXCUSED")
          ? [{ label: "Excused", value: String(count("EXCUSED")) }]
          : []),
      ],
    });
    if (!ok) return;
    setSaving(true);
    const records = students.map((s) => ({
      studentId: s.id,
      status: attendance[s.id],
    }));
    const result = await markAttendance({
      classId: selectedClassId,
      sectionId: selectedSectionId,
      date: selectedDate,
      records,
    });
    setSaving(false);
    if (result.error) {
      toast.error(result.error);
      return;
    }
    toast.success(`Attendance saved for ${result.count} students`);
    setSavedCount(students.length);
    router.refresh();
  };

  return (
    <div className="p-6 space-y-5 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Attendance</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Mark and track student attendance
          </p>
        </div>
        {canImport && (
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="flex items-center gap-2 h-9 px-4 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors self-start sm:self-auto"
          >
            <Upload className="w-4 h-4" />
            Import Attendance
          </button>
        )}
      </div>
      {canImport && (
        <ImportAttendanceDialog
          open={importOpen}
          onOpenChange={setImportOpen}
        />
      )}

      {/* Summary cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          {
            label: "Today's Rate",
            value: `${pct || "—"}%`,
            icon: Calendar,
            color:
              "bg-violet-100 text-violet-600 dark:bg-violet-900/30 dark:text-violet-400",
          },
          {
            label: "Present Today",
            value: (totalPresent || "—").toString(),
            icon: CheckCircle,
            color:
              "bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400",
          },
          {
            label: "Absent Today",
            value: (totalAbsent || "—").toString(),
            icon: XCircle,
            color:
              "bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400",
          },
          {
            label: "Classes Today",
            value: classes.length.toString(),
            icon: Users,
            color:
              "bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400",
          },
        ].map((card) => (
          <motion.div
            key={card.label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-xl border bg-card p-5"
          >
            <div className={`p-2 rounded-lg w-fit mb-3 ${card.color}`}>
              <card.icon className="w-4 h-4" />
            </div>
            <p className="text-2xl font-bold">{card.value}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{card.label}</p>
          </motion.div>
        ))}
      </div>

      {/* Mark Attendance Panel */}
      <div className="rounded-xl border bg-card overflow-hidden">
        <div className="p-4 border-b flex items-center justify-between flex-wrap gap-3">
          <h3 className="text-sm font-semibold">Mark Attendance</h3>
          <div
            id="tour-attendance-filters"
            className="flex gap-2 flex-wrap items-center"
          >
            <input
              aria-label="Attendance date"
              type="date"
              value={selectedDate}
              max={today}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                // The loaded statuses belong to the previous date; saving them
                // now would overwrite this date's attendance (D2).
                setStudents([]);
                setAttendance({});
                setSavedCount(0);
              }}
              className="h-8 px-2 rounded-lg border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <select
              aria-label="Select class"
              value={selectedClassId}
              onChange={(e) => {
                setSelectedClassId(e.target.value);
                setSelectedSectionId("");
                setStudents([]);
              }}
              disabled={isTeacher && availableClasses.length === 1}
              className="h-8 px-2 rounded-lg border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Select class</option>
              {availableClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Select section"
              value={selectedSectionId}
              onChange={(e) => {
                setSelectedSectionId(e.target.value);
                setStudents([]);
              }}
              disabled={
                !selectedClassId || (isTeacher && sections.length === 1)
              }
              className="h-8 px-2 rounded-lg border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Select section</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={loadStudents}
              disabled={loadingStudents}
              className="h-8 px-3 rounded-lg bg-muted text-xs font-medium hover:bg-muted/80 transition-colors flex items-center gap-1.5 disabled:opacity-60"
            >
              {loadingStudents ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : null}
              Load Students
            </button>
          </div>
        </div>

        {students.length > 0 && (
          <>
            <div
              id="tour-attendance-bulk-actions"
              className="flex items-center gap-2 px-4 py-2 border-b bg-muted/20"
            >
              <span className="text-xs text-muted-foreground mr-1">
                Mark all:
              </span>
              {canMark &&
                (Object.keys(STATUS_CONFIG) as AttendanceStatus[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => markAll(s)}
                    className={`text-[10px] px-2.5 py-1 rounded-full font-medium border transition-colors ${STATUS_CONFIG[s].color}`}
                  >
                    {STATUS_CONFIG[s].label}
                  </button>
                ))}
              <span className="ml-auto text-xs text-muted-foreground">
                {markedCount}/{students.length} marked
              </span>
            </div>
            <p
              className={`px-4 py-2 text-xs border-b ${
                savedCount > 0
                  ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
                  : "bg-muted/30 text-muted-foreground"
              }`}
            >
              {savedCount > 0
                ? `Attendance was already saved for ${savedCount} of ${students.length} students on this day. Saving again updates it.`
                : "Not taken yet for this day. Mark every student, or use Mark all."}
            </p>

            <div
              id="tour-attendance-roster"
              className="divide-y max-h-96 overflow-y-auto"
            >
              {students.map((student) => {
                const status = attendance[student.id];
                return (
                  <div
                    key={student.id}
                    className="flex items-center justify-between px-4 py-2.5 hover:bg-muted/20 transition-colors"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-6 h-6 rounded-full bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center text-[9px] font-bold text-violet-700 dark:text-violet-300">
                        {student.name
                          .split(" ")
                          .map((n) => n[0])
                          .join("")
                          .slice(0, 2)}
                      </div>
                      <div>
                        <p className="text-xs font-medium">{student.name}</p>
                        <p className="text-[10px] text-muted-foreground">
                          Roll #{student.rollNumber}
                          {!status && " · not marked"}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-1">
                      {(Object.keys(STATUS_CONFIG) as AttendanceStatus[]).map(
                        (s) => (
                          <button
                            key={s}
                            type="button"
                            title={STATUS_CONFIG[s].label}
                            disabled={!canMark}
                            onClick={() =>
                              setAttendance((prev) => ({
                                ...prev,
                                [student.id]: s,
                              }))
                            }
                            className={`w-7 h-7 rounded-lg text-[9px] font-bold border-2 transition-all ${
                              status === s
                                ? STATUS_CONFIG[s].color
                                : "border-border text-muted-foreground hover:border-muted-foreground"
                            }`}
                          >
                            {s[0]}
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {canMark && (
              <div className="p-4 border-t flex items-center justify-end gap-3">
                {markedCount < students.length && (
                  <span className="text-xs text-muted-foreground">
                    {students.length - markedCount} not marked
                  </span>
                )}
                <button
                  id="tour-attendance-submit-btn"
                  type="button"
                  onClick={saveAttendance}
                  disabled={saving || markedCount < students.length}
                  className="h-9 px-5 bg-violet-600 text-white rounded-lg text-sm font-medium hover:bg-violet-700 transition-colors flex items-center gap-2 disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Save Attendance
                </button>
              </div>
            )}
          </>
        )}

        {students.length === 0 && !loadingStudents && (
          <div className="h-24 flex items-center justify-center text-xs text-muted-foreground">
            Select a class and section, then click "Load Students" to mark
            attendance
          </div>
        )}
      </div>

      {/* Weekly chart */}
      <div className="rounded-xl border bg-card p-5">
        <h3 className="text-sm font-semibold mb-4">Weekly Attendance Trend</h3>
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={weeklyAttendance}>
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="hsl(var(--border))"
              vertical={false}
            />
            <XAxis
              dataKey="day"
              tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={{
                background: "hsl(var(--card))",
                border: "1px solid hsl(var(--border))",
                borderRadius: 8,
                fontSize: 12,
              }}
            />
            <Bar
              dataKey="present"
              name="Present"
              fill="#22c55e"
              radius={[4, 4, 0, 0]}
            />
            <Bar
              dataKey="absent"
              name="Absent"
              fill="#f87171"
              radius={[4, 4, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
