"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { Kori } from "@schoolos/ui";
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  MoreVertical,
  Upload,
  Download,
  ArrowUpDown,
  X,
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
  CreditCard,
  Printer,
  Loader2,
  GraduationCap,
} from "lucide-react";
import { toast } from "sonner";
import { useRouter, useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { useBrandHex } from "@/components/layout/brand";
import { useQueryState } from "@/hooks/use-query-state";
import { formatCurrency } from "@schoolos/utils";
import { StudentDialog } from "./student-dialog";
import { ImportStudentsDialog } from "./import-students-dialog";
import { ImportOptions } from "./import-options";
import { ImportHistoryDialog } from "@/components/fees/import-history-dialog";
import { Dialog } from "@/components/ui/dialog";
import { PromoteStudentsDialog } from "./promote-students-dialog";
import { StudentFeeCollection } from "./student-fee-collection";
import { FeeReceiptModal } from "@/components/fees/fee-receipt-modal";
import {
  getFeeReceiptDetails,
  type FeeReceiptData,
} from "@/lib/actions/fee-allocator";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { deleteStudent, getStudentDetails } from "@/lib/actions/students";
import { StudentPerformanceTab } from "./student-performance-tab";
import { StudentFeePlanPanel } from "./student-fee-plan";
import { ReportCardModal } from "@/components/exams/report-card-modal";
import { getStudentReportCard } from "@/lib/actions/exams";
import {
  Modal,
  Tabs,
  ConfigProvider,
  Pagination,
  Spin,
  Select,
  theme as antTheme,
} from "antd";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { unwrapAction } from "@/lib/action-result";
import {
  formatFieldValue,
  type StudentFieldDef,
} from "@/lib/students/extra-fields";

const FEE_BADGE: Record<string, string> = {
  PAID: "bg-green-50 text-green-700 border-green-200 dark:bg-green-950 dark:text-green-400 dark:border-green-800",
  PENDING:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950 dark:text-amber-400 dark:border-amber-800",
  OVERDUE:
    "bg-red-50 text-red-700 border-red-200 dark:bg-red-950 dark:text-red-400 dark:border-red-800",
  PARTIAL:
    "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-400 dark:border-blue-800",
  WAIVED:
    "bg-gray-50 text-gray-700 border-gray-200 dark:bg-gray-900 dark:text-gray-400 dark:border-gray-800",
  "NO DUES":
    "bg-green-50 text-green-700 border-green-200 dark:bg-green-950 dark:text-green-400 dark:border-green-800",
};

export function getStudentComputedFeeStatus(s: any): string {
  const pendingCharges = s.feeCharges || [];
  if (pendingCharges.length === 0) return "NO DUES";

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const hasOverdue = pendingCharges.some((c: any) => {
    if (c.status === "OVERDUE") return true;
    if (
      c.dueDate &&
      new Date(c.dueDate) < today &&
      c.status !== "PAID" &&
      c.status !== "WAIVED"
    ) {
      return true;
    }
    return false;
  });
  if (hasOverdue) return "OVERDUE";

  const hasPartial = pendingCharges.some((c: any) => c.status === "PARTIAL");
  if (hasPartial) return "PARTIAL";

  const hasPending = pendingCharges.some((c: any) => c.status === "PENDING");
  if (hasPending) return "PENDING";

  return "PAID";
}

const ATTENDANCE_BADGE: Record<string, { label: string; badge: string }> = {
  PRESENT: {
    label: "Present",
    badge:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-400 dark:border-emerald-800",
  },
  ABSENT: {
    label: "Absent",
    badge:
      "bg-red-50 text-red-700 border-red-200 dark:bg-red-950 dark:text-red-400 dark:border-red-800",
  },
  LATE: {
    label: "Late",
    badge:
      "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950 dark:text-amber-400 dark:border-amber-800",
  },
  EXCUSED: {
    label: "Excused",
    badge:
      "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-400 dark:border-blue-800",
  },
  NOT_MARKED: {
    label: "Not Marked",
    badge:
      "bg-gray-50 text-gray-500 border-gray-200 dark:bg-gray-900 dark:text-gray-400 dark:border-gray-800",
  },
};

interface Props {
  students: any[];
  classes: {
    id: string;
    name: string;
    sections: { id: string; name: string }[];
  }[];
  canEdit: boolean;
  /** School admins move the whole school up at the end of the year. */
  canPromote?: boolean;
  /** School admins can bring fee history in with their students. */
  canImportHistory?: boolean;
  /** Waiving what a student owes is the school admin's. */
  canWaiveFees?: boolean;
  /** The search, class and section filters the server used to load `students`. */
  appliedFilters?: { q: string; classId: string; sectionId: string };
  /** The school's own fields, in order. */
  studentFields?: StudentFieldDef[];
  /** School admins can change those fields. */
  canManageFields?: boolean;
}

/** One empty list for every render, so effects keyed on it don't loop. */
const NO_FIELDS: StudentFieldDef[] = [];

const PAGE_SIZES = [10, 20, 50, 100];

export function StudentsContent({
  students,
  classes,
  canEdit,
  canPromote = false,
  canImportHistory = false,
  canWaiveFees = false,
  appliedFilters,
  studentFields = NO_FIELDS,
  canManageFields = false,
}: Readonly<Props>) {
  // The school's fields shown as list columns, and those that can filter it.
  const listFields = studentFields.filter((f) => f.showInList);
  const filterFields = listFields.filter(
    (f) => f.type === "SELECT" || f.type === "YES_NO",
  );
  const [fieldFilters, setFieldFilters] = useState<Record<string, string>>({});
  const [exporting, setExporting] = useState(false);
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const brandColor = useBrandHex();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isDark = mounted && resolvedTheme === "dark";

  const [search, setSearch] = useQueryState("q", "");
  const [selectedClass, setSelectedClass] = useQueryState("classId", "");
  const [selectedSection, setSelectedSection] = useQueryState("sectionId", "");
  const [selectedFeeStatus, setSelectedFeeStatus] = useQueryState(
    "feeStatus",
    "all",
  );
  const [selectedAttendanceStatus, setSelectedAttendanceStatus] = useQueryState(
    "attendanceStatus",
    "all",
  );
  const [sortBy, setSortBy] = useQueryState("sortBy", "default");

  // Filter changes only update the URL (no server round trip, P8). The server
  // narrows the list by search, class and section, so when those drift from
  // what it last applied, ask it to reload the list for the current URL.
  useEffect(() => {
    if (!appliedFilters) return;
    const inSync =
      search.trim() === appliedFilters.q &&
      selectedClass === appliedFilters.classId &&
      selectedSection === appliedFilters.sectionId;
    if (inSync) return;
    const timer = setTimeout(() => router.refresh(), 400);
    return () => clearTimeout(timer);
  }, [search, selectedClass, selectedSection, appliedFilters, router]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [dialog, setDialog] = useState<
    | "closed"
    | "create"
    | "edit"
    | "import"
    | "import-choice"
    | "import-history"
    | "promote"
  >("closed");
  const [editTarget, setEditTarget] = useState<any>(null);
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [waiveOnRemove, setWaiveOnRemove] = useState(false);

  // What the student being removed still owes, from the open charges on the list row.
  const deleteTargetOutstanding = useMemo(() => {
    if (!deleteTarget?.feeCharges) return 0;
    return deleteTarget.feeCharges.reduce(
      (sum: number, charge: any) =>
        sum +
        (charge.items || []).reduce(
          (s: number, item: any) =>
            item.status === "WAIVED"
              ? s
              : s + Math.max(0, Number(item.amount) - Number(item.paidAmount)),
          0,
        ),
      0,
    );
  }, [deleteTarget]);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [expandedChargeId, setExpandedChargeId] = useState<string | null>(null);
  const [detailsModal, setDetailsModal] = useState<{
    open: boolean;
    loading: boolean;
    student: any;
    activeTab: string;
  }>({ open: false, loading: false, student: null, activeTab: "1" });

  const [reportCardModal, setReportCardModal] = useState<{
    open: boolean;
    loading: boolean;
    data: any;
  }>({ open: false, loading: false, data: null });

  const handleViewReportCard = async (examId: string) => {
    if (!detailsModal.student?.id) return;
    setReportCardModal({ open: true, loading: true, data: null });
    try {
      const card = unwrapAction(
        await getStudentReportCard(examId, detailsModal.student.id),
      );
      setReportCardModal({ open: true, loading: false, data: card });
    } catch (err: any) {
      setReportCardModal({ open: false, loading: false, data: null });
      toast.error(err.message || "Failed to load report card");
    }
  };

  const [receiptModal, setReceiptModal] = useState<{
    open: boolean;
    loadingReceiptNo: string | null;
    data: FeeReceiptData | null;
  }>({ open: false, loadingReceiptNo: null, data: null });

  const handlePrintPastReceipt = async (receiptNo: string) => {
    setReceiptModal((prev) => ({ ...prev, loadingReceiptNo: receiptNo }));
    try {
      const res = await getFeeReceiptDetails(receiptNo);
      if (res.success && res.data) {
        setReceiptModal({ open: true, loadingReceiptNo: null, data: res.data });
      } else {
        toast.error(res.error || "Failed to load receipt");
        setReceiptModal((prev) => ({ ...prev, loadingReceiptNo: null }));
      }
    } catch {
      toast.error("Failed to fetch receipt");
      setReceiptModal((prev) => ({ ...prev, loadingReceiptNo: null }));
    }
  };

  // Get available sections based on selected class (from classes data and students records)
  const availableSections = useMemo(() => {
    const sectionMap = new Map<string, { id: string; name: string }>();

    // 1. From classes data
    if (selectedClass) {
      const cls = classes.find(
        (c) => c.id === selectedClass || c.name === selectedClass,
      );
      cls?.sections?.forEach((s: any) => {
        if (s?.name)
          sectionMap.set(s.name, { id: s.id || s.name, name: s.name });
      });
    } else {
      classes.forEach((c) => {
        c.sections?.forEach((s: any) => {
          if (s?.name && !sectionMap.has(s.name)) {
            sectionMap.set(s.name, { id: s.id || s.name, name: s.name });
          }
        });
      });
    }

    // 2. Also extract from student records (guarantees sections always show up regardless of caching)
    const targetStudents = selectedClass
      ? students.filter(
          (s) =>
            s.classId === selectedClass ||
            s.class?.name === selectedClass ||
            s.class?.id === selectedClass,
        )
      : students;

    targetStudents.forEach((s) => {
      const secName = s.section?.name;
      const secId = s.sectionId || s.section?.id || secName;
      if (secName && !sectionMap.has(secName)) {
        sectionMap.set(secName, { id: secId, name: secName });
      }
    });

    return Array.from(sectionMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }, [classes, students, selectedClass]);

  // Filter and Sort Students
  const filteredAndSorted = useMemo(() => {
    let result = students.filter((s) => {
      const q = search.toLowerCase().trim();
      const matchSearch =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.rollNumber.toLowerCase().includes(q) ||
        s.admissionNumber.toLowerCase().includes(q) ||
        s.parentName?.toLowerCase().includes(q) ||
        s.parentPhone?.includes(q);

      const matchClass =
        !selectedClass ||
        s.classId === selectedClass ||
        s.class?.id === selectedClass ||
        s.class?.name === selectedClass;

      const matchSection =
        !selectedSection ||
        s.sectionId === selectedSection ||
        s.section?.id === selectedSection ||
        s.section?.name === selectedSection;

      // Fee Status matching
      const studentFeeStatus = getStudentComputedFeeStatus(s);
      const matchFeeStatus =
        selectedFeeStatus === "all" ||
        (selectedFeeStatus === "NO_DUES"
          ? studentFeeStatus === "NO DUES" || studentFeeStatus === "PAID"
          : studentFeeStatus === selectedFeeStatus);

      // Attendance Status matching
      const studentAttendanceStatus =
        s.attendances?.[0]?.status ?? "NOT_MARKED";
      const matchAttendance =
        selectedAttendanceStatus === "all" ||
        studentAttendanceStatus === selectedAttendanceStatus;

      const matchFields = Object.entries(fieldFilters).every(([key, want]) => {
        if (want === "all") return true;
        const value = s.extraFields?.[key];
        if (want === "__none") return value === undefined || value === "";
        if (want === "__yes") return value === true;
        if (want === "__no") return value === false;
        return value === want;
      });

      return (
        matchSearch &&
        matchClass &&
        matchSection &&
        matchFeeStatus &&
        matchAttendance &&
        matchFields
      );
    });

    // Sorting
    result = [...result].sort((a, b) => {
      switch (sortBy) {
        case "roll_asc": {
          const aNum = Number.parseInt(a.rollNumber, 10);
          const bNum = Number.parseInt(b.rollNumber, 10);
          if (!Number.isNaN(aNum) && !Number.isNaN(bNum)) return aNum - bNum;
          return a.rollNumber.localeCompare(b.rollNumber, undefined, {
            numeric: true,
          });
        }
        case "roll_desc": {
          const aNum = Number.parseInt(a.rollNumber, 10);
          const bNum = Number.parseInt(b.rollNumber, 10);
          if (!Number.isNaN(aNum) && !Number.isNaN(bNum)) return bNum - aNum;
          return b.rollNumber.localeCompare(a.rollNumber, undefined, {
            numeric: true,
          });
        }
        case "name_asc":
          return a.name.localeCompare(b.name);
        case "name_desc":
          return b.name.localeCompare(a.name);
        case "admission_asc":
          return a.admissionNumber.localeCompare(b.admissionNumber, undefined, {
            numeric: true,
          });
        case "admission_desc":
          return b.admissionNumber.localeCompare(a.admissionNumber, undefined, {
            numeric: true,
          });
        default:
          return 0;
      }
    });

    return result;
  }, [
    students,
    search,
    selectedClass,
    selectedSection,
    selectedFeeStatus,
    selectedAttendanceStatus,
    fieldFilters,
    sortBy,
  ]);

  // A shorter list (a filter, a removed student) can leave the page past
  // its end; show the last page instead.
  const lastPage = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
  const currentPage = Math.min(page, lastPage);
  const paginated = filteredAndSorted.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  const hasActiveFilters = Boolean(
    search ||
    selectedClass ||
    selectedSection ||
    selectedFeeStatus !== "all" ||
    selectedAttendanceStatus !== "all" ||
    Object.values(fieldFilters).some((v) => v !== "all") ||
    sortBy !== "default",
  );

  const handleResetFilters = () => {
    setSearch("");
    setSelectedClass("");
    setSelectedSection("");
    setSelectedFeeStatus("all");
    setSelectedAttendanceStatus("all");
    setFieldFilters({});
    setSortBy("default");
    setPage(1);
  };

  const handleEdit = (student: any) => {
    setEditTarget(student);
    setDialog("edit");
    setOpenMenuId(null);
  };

  const handleDelete = async () => {
    const result = await deleteStudent(deleteTarget.id, {
      waiveOpenCharges: waiveOnRemove && deleteTargetOutstanding > 0,
    });
    if (result.error) {
      toast.error(result.error);
    } else {
      toast.success(
        result.waivedCount
          ? `Student removed and ${result.waivedCount} unpaid fee items waived`
          : "Student removed",
      );
      router.refresh();
    }
  };

  const handleOpenStudentModal = async (
    studentId: string,
    initialTab: string = "1",
  ) => {
    setDetailsModal({
      open: true,
      loading: true,
      student: null,
      activeTab: initialTab,
    });
    setExpandedChargeId(null);
    const result = await getStudentDetails(studentId);
    if (result.success) {
      setDetailsModal({
        open: true,
        loading: false,
        student: result.student,
        activeTab: initialTab,
      });
    } else {
      setDetailsModal({
        open: false,
        loading: false,
        student: null,
        activeTab: "1",
      });
      toast.error(result.error || "Failed to load student details");
    }
  };

  const refreshStudentDetails = async (studentId: string) => {
    const result = await getStudentDetails(studentId);
    if (result.success) {
      setDetailsModal((prev) => ({ ...prev, student: result.student }));
    }
    router.refresh();
  };

  const handleRowClick = (studentId: string) => {
    handleOpenStudentModal(studentId, "1");
  };

  // The search box links here with ?student=<id> to open that profile.
  const studentToOpen = useSearchParams().get("student");
  const openStudent = useRef(handleOpenStudentModal);
  openStudent.current = handleOpenStudentModal;
  useEffect(() => {
    if (!studentToOpen || !canEdit) return;
    openStudent.current(studentToOpen, "1");
    // Opened once: a refresh or Back shouldn't open it again.
    const params = new URLSearchParams(window.location.search);
    params.delete("student");
    const rest = params.toString();
    window.history.replaceState(
      null,
      "",
      rest ? `${window.location.pathname}?${rest}` : window.location.pathname,
    );
  }, [studentToOpen, canEdit]);

  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? antTheme.darkAlgorithm : antTheme.defaultAlgorithm,
        token: {
          colorPrimary: brandColor,
          borderRadius: 8,
          colorBgContainer: isDark ? "#09090b" : "#ffffff",
          colorBgElevated: isDark ? "#18181b" : "#ffffff",
          colorBorder: isDark ? "#27272a" : "#e4e4e7",
          colorBorderSecondary: isDark ? "#27272a" : "#f4f4f5",
          colorText: isDark ? "#f4f4f5" : "#09090b",
          colorTextSecondary: isDark ? "#a1a1aa" : "#71717a",
        },
      }}
    >
      <div className="p-6 space-y-5 w-full">
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div>
            <h1 className="text-2xl font-bold">Students</h1>
            <p className="text-muted-foreground text-sm mt-1">
              {students.length} students enrolled
              {hasActiveFilters && (
                <span className="text-violet-600 font-medium ml-1.5">
                  ({filteredAndSorted.length} matching filters)
                </span>
              )}
            </p>
          </div>
          {canEdit && (
            <div id="tour-students-actions" className="flex items-center gap-3">
              {canPromote && (
                <button
                  type="button"
                  onClick={() => setDialog("promote")}
                  className="flex items-center gap-2 h-9 px-4 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors"
                >
                  <GraduationCap className="w-4 h-4" />
                  Promote
                </button>
              )}
              <button
                type="button"
                disabled={exporting || filteredAndSorted.length === 0}
                onClick={async () => {
                  setExporting(true);
                  try {
                    const { downloadStudentsExport } =
                      await import("@/lib/students-export");
                    await downloadStudentsExport(
                      filteredAndSorted,
                      studentFields,
                    );
                  } catch {
                    toast.error("Couldn't make the file. Try again.");
                  } finally {
                    setExporting(false);
                  }
                }}
                title="Download the students shown as an Excel file"
                className="flex items-center gap-2 h-9 px-4 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors disabled:opacity-50"
              >
                {exporting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                Export
              </button>
              <button
                type="button"
                onClick={() =>
                  setDialog(canImportHistory ? "import-choice" : "import")
                }
                className="flex items-center gap-2 h-9 px-4 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors"
              >
                <Upload className="w-4 h-4" />
                Import
              </button>
              <button
                type="button"
                onClick={() => setDialog("create")}
                className="flex items-center gap-2 h-9 px-4 bg-violet-600 text-white rounded-lg text-sm font-medium hover:bg-violet-700 transition-colors shadow-sm"
              >
                <Plus className="w-4 h-4" />
                Add Student
              </button>
            </div>
          )}
        </div>

        {/* Filter Bar */}
        <div
          id="tour-students-filters"
          className="flex gap-2.5 flex-wrap items-center bg-card p-3 rounded-xl border"
        >
          {/* Search */}
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              aria-label="Search students"
              placeholder="Search name, roll, admission, parent..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full h-9 pl-9 pr-3 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          {/* Class Filter */}
          <Select
            placeholder="All Classes"
            value={selectedClass || undefined}
            onChange={(val) => {
              setSelectedClass(val || "");
              setSelectedSection("");
              setPage(1);
            }}
            allowClear
            className="min-w-[130px] h-9"
            options={[
              { label: "All Classes", value: "" },
              ...classes.map((c) => ({ label: c.name, value: c.id })),
            ]}
          />

          {/* Section Filter */}
          <Select
            placeholder="All Sections"
            value={selectedSection || undefined}
            onChange={(val) => {
              setSelectedSection(val || "");
              setPage(1);
            }}
            allowClear
            className="min-w-[130px] h-9"
            options={[
              { label: "All Sections", value: "" },
              ...availableSections.map((s) => ({
                label: `Section ${s.name}`,
                value: s.name,
              })),
            ]}
          />

          {/* Fee Status Filter */}
          <Select
            placeholder="Fee Status"
            value={selectedFeeStatus}
            onChange={(val) => {
              setSelectedFeeStatus(val);
              setPage(1);
            }}
            className="min-w-[150px] h-9"
            options={[
              { label: "Fee: All Statuses", value: "all" },
              { label: "Fee: Pending", value: "PENDING" },
              { label: "Fee: Paid / No Dues", value: "PAID" },
              { label: "Fee: Partial", value: "PARTIAL" },
              { label: "Fee: Overdue", value: "OVERDUE" },
              { label: "Fee: Waived", value: "WAIVED" },
            ]}
          />

          {/* Attendance Filter */}
          <Select
            placeholder="Attendance"
            value={selectedAttendanceStatus}
            onChange={(val) => {
              setSelectedAttendanceStatus(val);
              setPage(1);
            }}
            className="min-w-[160px] h-9"
            options={[
              { label: "Attendance: All", value: "all" },
              { label: "Attendance: Present", value: "PRESENT" },
              { label: "Attendance: Absent", value: "ABSENT" },
              { label: "Attendance: Late", value: "LATE" },
              { label: "Attendance: Excused", value: "EXCUSED" },
              { label: "Attendance: Not Marked", value: "NOT_MARKED" },
            ]}
          />

          {/* The school's own fields shown in the list */}
          {filterFields.map((f) => (
            <Select
              key={f.key}
              aria-label={`Filter by ${f.label}`}
              value={fieldFilters[f.key] ?? "all"}
              onChange={(val) => {
                setFieldFilters((prev) => ({ ...prev, [f.key]: val }));
                setPage(1);
              }}
              className="min-w-[150px] h-9"
              options={[
                { label: `${f.label}: All`, value: "all" },
                ...(f.type === "YES_NO"
                  ? [
                      { label: `${f.label}: Yes`, value: "__yes" },
                      { label: `${f.label}: No`, value: "__no" },
                    ]
                  : f.options.map((o) => ({
                      label: `${f.label}: ${o}`,
                      value: o,
                    }))),
                { label: `${f.label}: Not set`, value: "__none" },
              ]}
            />
          ))}

          {/* Sort Options */}
          <div className="flex items-center gap-1.5">
            <ArrowUpDown className="w-3.5 h-3.5 text-muted-foreground hidden sm:block" />
            <Select
              value={sortBy}
              onChange={(val) => {
                setSortBy(val);
                setPage(1);
              }}
              className="min-w-[180px] h-9 font-medium"
              options={[
                { label: "Sort: Default", value: "default" },
                { label: "Roll Number (1 → 100)", value: "roll_asc" },
                { label: "Roll Number (100 → 1)", value: "roll_desc" },
                { label: "Name (A → Z)", value: "name_asc" },
                { label: "Name (Z → A)", value: "name_desc" },
                { label: "Admission No. (A → Z)", value: "admission_asc" },
                { label: "Admission No. (Z → A)", value: "admission_desc" },
              ]}
            />
          </div>

          {/* Reset Filters */}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="flex items-center gap-1 h-9 px-3 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-lg border border-red-200 dark:border-red-800 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              Reset
            </button>
          )}
        </div>

        {/* Table */}
        <motion.div
          id="tour-students-table"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative rounded-xl border bg-card overflow-x-auto shadow-sm"
        >
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/30">
                <th className="h-10 px-5 text-left text-xs font-medium text-muted-foreground uppercase">
                  Student
                </th>
                <th className="h-10 px-4 text-left text-xs font-medium text-muted-foreground uppercase">
                  Admission No.
                </th>
                <th className="h-10 px-4 text-left text-xs font-medium text-muted-foreground uppercase">
                  Class
                </th>
                <th className="h-10 px-4 text-left text-xs font-medium text-muted-foreground uppercase">
                  Parent
                </th>
                {listFields.map((f) => (
                  <th
                    key={f.key}
                    className="h-10 px-4 text-left text-xs font-medium text-muted-foreground uppercase whitespace-nowrap"
                  >
                    {f.label}
                  </th>
                ))}
                <th className="h-10 px-4 text-left text-xs font-medium text-muted-foreground uppercase">
                  Attendance
                </th>
                <th className="h-10 px-4 text-left text-xs font-medium text-muted-foreground uppercase">
                  Fee Status
                </th>
                {canEdit && (
                  <th className="h-10 px-4 text-left text-xs font-medium text-muted-foreground uppercase">
                    Actions
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {paginated.map((s, i) => {
                const attRecord = s.attendances?.[0]?.status ?? "NOT_MARKED";
                const attConfig =
                  ATTENDANCE_BADGE[attRecord] ?? ATTENDANCE_BADGE.NOT_MARKED;

                return (
                  <motion.tr
                    key={s.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1, transition: { delay: i * 0.02 } }}
                    className="border-b hover:bg-muted/30 transition-colors cursor-pointer"
                    onClick={() => handleRowClick(s.id)}
                  >
                    <td className="h-12 px-5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-full bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center text-[10px] font-semibold text-violet-700 dark:text-violet-300 flex-shrink-0">
                          {s.name
                            .split(" ")
                            .map((n: string) => n[0])
                            .join("")
                            .slice(0, 2)}
                        </div>
                        <div>
                          <p className="text-xs font-medium">{s.name}</p>
                          <p className="text-[10px] text-muted-foreground">
                            Roll #{s.rollNumber}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="h-12 px-4 text-xs text-muted-foreground">
                      {s.admissionNumber}
                    </td>
                    <td className="h-12 px-4 text-xs">
                      {s.class?.name} · {s.section?.name}
                    </td>
                    <td className="h-12 px-4">
                      <p className="text-xs font-medium">{s.parentName}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {s.parentPhone}
                      </p>
                    </td>
                    {listFields.map((f) => (
                      <td
                        key={f.key}
                        className="h-12 px-4 text-xs whitespace-nowrap"
                      >
                        {formatFieldValue(f, s.extraFields?.[f.key]) || (
                          <span className="text-muted-foreground">–</span>
                        )}
                      </td>
                    ))}
                    <td className="h-12 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border ${attConfig.badge}`}
                      >
                        {attConfig.label}
                      </span>
                    </td>
                    <td className="h-12 px-4">
                      {(() => {
                        const feeStatus = getStudentComputedFeeStatus(s);
                        return (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border ${FEE_BADGE[feeStatus] ?? FEE_BADGE.PAID}`}
                          >
                            {feeStatus}
                          </span>
                        );
                      })()}
                    </td>
                    {canEdit && (
                      <td
                        className="h-12 px-4"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              id={
                                i === 0
                                  ? "tour-students-row-actions"
                                  : undefined
                              }
                              type="button"
                              aria-label="Student actions"
                              className="p-1.5 rounded-lg hover:bg-muted transition-colors focus:outline-none focus:ring-2 focus:ring-violet-500/20 data-[state=open]:bg-muted"
                            >
                              <MoreVertical className="w-3.5 h-3.5" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-40">
                            <DropdownMenuItem onClick={() => handleEdit(s)}>
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleOpenStudentModal(s.id, "2")}
                              className="text-violet-600 dark:text-violet-400 font-medium focus:text-violet-600 focus:bg-violet-50 dark:focus:bg-violet-950/30"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>Collect Fee</span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => setDeleteTarget(s)}
                              className="text-red-600 focus:text-red-600 focus:bg-red-50 dark:focus:bg-red-950/20"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    )}
                  </motion.tr>
                );
              })}
              {paginated.length === 0 && (
                <tr>
                  <td colSpan={(canEdit ? 7 : 6) + listFields.length}>
                    <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
                      <Kori
                        pose={hasActiveFilters ? "thinking" : "sleeping"}
                        width={128}
                        className="mb-3"
                      />
                      <p className="text-sm font-semibold mb-1">
                        {hasActiveFilters
                          ? "No students match your filters"
                          : "No students yet"}
                      </p>
                      <p className="text-xs text-muted-foreground mb-4 max-w-xs">
                        {hasActiveFilters
                          ? "Try adjusting or resetting your search and filter criteria."
                          : "Add your first student to get started tracking enrollment."}
                      </p>
                      {canEdit && canImportHistory && !hasActiveFilters && (
                        <div className="w-full max-w-2xl mb-4">
                          <ImportOptions
                            onStudentsOnly={() => setDialog("import")}
                            onWithHistory={() => setDialog("import-history")}
                          />
                        </div>
                      )}
                      {hasActiveFilters ? (
                        <button
                          type="button"
                          onClick={handleResetFilters}
                          className="h-8 px-4 border rounded-lg text-xs hover:bg-muted transition-colors"
                        >
                          Reset filters
                        </button>
                      ) : (
                        canEdit && (
                          <button
                            type="button"
                            onClick={() => setDialog("create")}
                            className="flex items-center gap-2 h-8 px-4 bg-violet-600 text-white rounded-lg text-xs font-medium hover:bg-violet-700 transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" /> Add Student
                          </button>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </motion.div>

        {/* Pagination: shown while there's more than the smallest page,
            so the page size can always be changed back. */}
        {filteredAndSorted.length > PAGE_SIZES[0] && (
          <div className="flex justify-end">
            <Pagination
              current={currentPage}
              pageSize={pageSize}
              total={filteredAndSorted.length}
              pageSizeOptions={PAGE_SIZES}
              showSizeChanger
              showLessItems
              responsive
              showTotal={(total, [start, end]) =>
                `${start}–${end} of ${total} student${total === 1 ? "" : "s"}`
              }
              onChange={(nextPage, nextSize) => {
                // A new page size starts again from the first page.
                setPage(nextSize === pageSize ? nextPage : 1);
                setPageSize(nextSize);
              }}
            />
          </div>
        )}

        <StudentDialog
          open={dialog === "create" || dialog === "edit"}
          onOpenChange={(open) => {
            if (!open) {
              setDialog("closed");
              setEditTarget(null);
            }
          }}
          student={editTarget}
          fields={studentFields}
          canManageFields={canManageFields}
          classes={classes}
        />

        <PromoteStudentsDialog
          open={dialog === "promote"}
          onOpenChange={(open) => {
            if (!open) setDialog("closed");
          }}
        />
        <ImportStudentsDialog
          open={dialog === "import"}
          onOpenChange={(open) => {
            if (!open) setDialog("closed");
          }}
          classes={classes}
          fields={studentFields}
          canManageFields={canManageFields}
        />
        {canImportHistory && (
          <>
            <Dialog
              open={dialog === "import-choice"}
              onOpenChange={(open) => {
                if (!open) setDialog("closed");
              }}
              title="Import Students"
              description="Choose how to bring your students in"
              icon={<Upload className="w-5 h-5" />}
              className="max-w-2xl"
            >
              <ImportOptions
                onStudentsOnly={() => setDialog("import")}
                onWithHistory={() => setDialog("import-history")}
              />
            </Dialog>
            <ImportHistoryDialog
              withStudents
              open={dialog === "import-history"}
              onOpenChange={(open) => {
                if (!open) setDialog("closed");
              }}
            />
          </>
        )}

        <ConfirmDialog
          open={!!deleteTarget}
          onOpenChange={(open) => {
            if (!open) {
              setDeleteTarget(null);
              setWaiveOnRemove(false);
            }
          }}
          title="Remove Student"
          description={`Are you sure you want to remove ${deleteTarget?.name}? This will deactivate their account but preserve historical records.`}
          confirmLabel="Remove"
          onConfirm={handleDelete}
        >
          {canWaiveFees && deleteTargetOutstanding > 0 && (
            <label className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={waiveOnRemove}
                onChange={(e) => setWaiveOnRemove(e.target.checked)}
              />
              <span>
                Also waive the {formatCurrency(deleteTargetOutstanding)} they
                still owe.
                <span className="block text-xs text-muted-foreground mt-0.5">
                  Leave unticked to keep collecting these dues.
                </span>
              </span>
            </label>
          )}
        </ConfirmDialog>

        <Modal
          open={detailsModal.open}
          onCancel={() =>
            setDetailsModal({
              open: false,
              loading: false,
              student: null,
              activeTab: "1",
            })
          }
          footer={null}
          width={1000}
          destroyOnHidden
          title={
            detailsModal.student
              ? (() => {
                  let outstanding = 0;
                  if (detailsModal.student?.feeCharges) {
                    detailsModal.student.feeCharges.forEach((c: any) => {
                      if (c.status !== "WAIVED") {
                        c.items?.forEach((i: any) => {
                          if (i.status !== "WAIVED") {
                            outstanding +=
                              parseFloat(i.amount || 0) -
                              parseFloat(i.paidAmount || 0);
                          }
                        });
                      }
                    });
                  }

                  return (
                    <div className="flex items-center justify-between pr-8">
                      <div>
                        <h2 className="text-xl font-bold m-0">
                          {detailsModal.student.name}
                        </h2>
                        <p className="text-sm text-muted-foreground font-normal">
                          {detailsModal.student.class?.name} ·{" "}
                          {detailsModal.student.section?.name} | Roll No:{" "}
                          {detailsModal.student.rollNumber}
                        </p>
                      </div>
                      {outstanding > 0 &&
                        canEdit &&
                        detailsModal.activeTab !== "2" && (
                          <button
                            type="button"
                            onClick={() =>
                              setDetailsModal((prev) => ({
                                ...prev,
                                activeTab: "2",
                              }))
                            }
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-violet-600 text-white hover:bg-violet-700 rounded-lg text-xs font-semibold shadow-sm transition-colors"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Collect Fee ({formatCurrency(outstanding)})
                          </button>
                        )}
                    </div>
                  );
                })()
              : "Student Details"
          }
        >
          {detailsModal.loading ? (
            <div className="flex justify-center items-center py-20">
              <Spin size="large" />
            </div>
          ) : detailsModal.student ? (
            (() => {
              let outstanding = 0;
              if (detailsModal.student?.feeCharges) {
                detailsModal.student.feeCharges.forEach((c: any) => {
                  if (c.status !== "WAIVED") {
                    c.items?.forEach((i: any) => {
                      if (i.status !== "WAIVED") {
                        outstanding +=
                          parseFloat(i.amount || 0) -
                          parseFloat(i.paidAmount || 0);
                      }
                    });
                  }
                });
              }

              return (
                <Tabs
                  activeKey={detailsModal.activeTab}
                  onChange={(key) =>
                    setDetailsModal((prev) => ({ ...prev, activeTab: key }))
                  }
                  items={[
                    {
                      key: "1",
                      label: "Details",
                      children: (
                        <div className="grid grid-cols-2 gap-4 py-4 max-h-[60vh] overflow-y-auto scrollbar-hide">
                          <div>
                            <p className="text-xs text-muted-foreground font-medium uppercase mb-1">
                              Admission No.
                            </p>
                            <p className="text-sm font-medium">
                              {detailsModal.student.admissionNumber}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground font-medium uppercase mb-1">
                              Gender
                            </p>
                            <p className="text-sm font-medium">
                              {detailsModal.student.gender}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground font-medium uppercase mb-1">
                              Date of Birth
                            </p>
                            <p className="text-sm font-medium">
                              {detailsModal.student.dateOfBirth
                                ? new Date(
                                    detailsModal.student.dateOfBirth,
                                  ).toLocaleDateString()
                                : "N/A"}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground font-medium uppercase mb-1">
                              Status
                            </p>
                            <p className="text-sm font-medium">
                              {detailsModal.student.isActive
                                ? "Active"
                                : "Inactive"}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground font-medium uppercase mb-1">
                              APAAR ID
                            </p>
                            <p className="text-sm font-medium font-mono">
                              {detailsModal.student.apaarId || (
                                <span className="font-sans text-muted-foreground">
                                  Not added
                                </span>
                              )}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground font-medium uppercase mb-1">
                              PAN Number
                            </p>
                            <p className="text-sm font-medium font-mono">
                              {detailsModal.student.panNumber || (
                                <span className="font-sans text-muted-foreground">
                                  Not added
                                </span>
                              )}
                            </p>
                          </div>
                          <div className="col-span-2 pt-4 border-t mt-2">
                            <h4 className="text-sm font-bold mb-3">
                              Parent Details
                            </h4>
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <p className="text-xs text-muted-foreground font-medium uppercase mb-1">
                                  Name
                                </p>
                                <p className="text-sm font-medium">
                                  {detailsModal.student.parentName}
                                </p>
                              </div>
                              <div>
                                <p className="text-xs text-muted-foreground font-medium uppercase mb-1">
                                  Phone
                                </p>
                                <p className="text-sm font-medium">
                                  {detailsModal.student.parentPhone}
                                </p>
                              </div>
                              <div className="col-span-2">
                                <p className="text-xs text-muted-foreground font-medium uppercase mb-1">
                                  Address
                                </p>
                                <p className="text-sm font-medium">
                                  {detailsModal.student.address || "N/A"}
                                </p>
                              </div>
                            </div>
                          </div>
                          {studentFields.length > 0 && (
                            <div className="col-span-2 pt-4 border-t mt-2">
                              <h4 className="text-sm font-bold mb-3">
                                More Details
                              </h4>
                              <div className="grid grid-cols-2 gap-4">
                                {studentFields.map((f) => (
                                  <div key={f.key}>
                                    <p className="text-xs text-muted-foreground font-medium uppercase mb-1">
                                      {f.label}
                                    </p>
                                    <p className="text-sm font-medium">
                                      {formatFieldValue(
                                        f,
                                        detailsModal.student.extraFields?.[
                                          f.key
                                        ],
                                      ) || (
                                        <span className="text-muted-foreground">
                                          Not added
                                        </span>
                                      )}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      ),
                    },
                    {
                      key: "2",
                      label:
                        outstanding > 0 ? (
                          <span className="flex items-center gap-1.5 font-semibold text-violet-600 dark:text-violet-400">
                            Collect Fee
                            <span className="px-1.5 py-0.5 rounded-full bg-violet-100 dark:bg-violet-900/50 text-[10px] text-violet-700 dark:text-violet-300 font-bold">
                              {formatCurrency(outstanding)}
                            </span>
                          </span>
                        ) : (
                          "Collect Fee"
                        ),
                      children: (
                        <div className="max-h-[65vh] overflow-y-auto scrollbar-hide pr-1">
                          <StudentFeeCollection
                            student={detailsModal.student}
                            canEdit={canEdit}
                            canWaive={canWaiveFees}
                            onPaymentSuccess={() =>
                              refreshStudentDetails(detailsModal.student.id)
                            }
                            onWaiveSuccess={() =>
                              refreshStudentDetails(detailsModal.student.id)
                            }
                          />
                        </div>
                      ),
                    },
                    {
                      key: "3",
                      label: "Fee History",
                      children: (
                        <div className="py-4 space-y-4 max-h-[60vh] overflow-y-auto scrollbar-hide">
                          <div className="flex justify-between items-center p-4 bg-violet-50 dark:bg-violet-950/20 border border-violet-100 dark:border-violet-900 rounded-lg mb-6">
                            <span className="font-semibold text-violet-800 dark:text-violet-300">
                              Total Outstanding Due
                            </span>
                            <span className="text-lg font-bold text-violet-900 dark:text-violet-200">
                              {formatCurrency(outstanding)}
                            </span>
                          </div>

                          {detailsModal.student.advanceLedgers &&
                            detailsModal.student.advanceLedgers.length > 0 && (
                              <div className="p-4 bg-emerald-50 dark:bg-emerald-950/20 rounded-lg border border-emerald-100 dark:border-emerald-900 mb-6">
                                <h4 className="text-sm font-bold text-emerald-800 dark:text-emerald-300 mb-2">
                                  Advance Payments
                                </h4>
                                <div className="space-y-2">
                                  {detailsModal.student.advanceLedgers.map(
                                    (ledger: any) => (
                                      <div
                                        key={ledger.id}
                                        className="flex justify-between items-center text-sm"
                                      >
                                        <span className="text-emerald-700 dark:text-emerald-400">
                                          {ledger.description || "Advance Paid"}
                                        </span>
                                        <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                                          {formatCurrency(
                                            parseFloat(ledger.amount),
                                          )}
                                        </span>
                                      </div>
                                    ),
                                  )}
                                </div>
                              </div>
                            )}

                          <h4 className="text-sm font-bold">Recent Fee Dues</h4>
                          {detailsModal.student.feeCharges &&
                          detailsModal.student.feeCharges.length > 0 ? (
                            <div className="space-y-3">
                              {detailsModal.student.feeCharges.map(
                                (charge: any) => {
                                  const totalAmount =
                                    charge.items?.reduce(
                                      (sum: number, item: any) =>
                                        sum + parseFloat(item.amount),
                                      0,
                                    ) || 0;
                                  const isExpanded =
                                    expandedChargeId === charge.id;
                                  return (
                                    <div
                                      key={charge.id}
                                      className="border rounded-lg overflow-hidden"
                                    >
                                      <div
                                        className="flex justify-between items-center p-3 cursor-pointer hover:bg-muted/30 transition-colors"
                                        onClick={() =>
                                          setExpandedChargeId(
                                            isExpanded ? null : charge.id,
                                          )
                                        }
                                      >
                                        <div>
                                          <p className="text-sm font-medium">
                                            {charge.title}
                                          </p>
                                          <p className="text-xs text-muted-foreground">
                                            Due:{" "}
                                            {new Date(
                                              charge.dueDate,
                                            ).toLocaleDateString("default", {
                                              month: "short",
                                              year: "numeric",
                                            })}
                                          </p>
                                        </div>
                                        <div className="text-right">
                                          <p className="text-sm font-bold">
                                            {formatCurrency(totalAmount)}
                                          </p>
                                          <span
                                            className={`inline-flex items-center px-2 py-0.5 mt-1 rounded-full text-[10px] font-medium border ${FEE_BADGE[charge.status] ?? FEE_BADGE.PAID}`}
                                          >
                                            {charge.status}
                                          </span>
                                        </div>
                                      </div>
                                      {isExpanded &&
                                        charge.items &&
                                        charge.items.length > 0 && (
                                          <div className="bg-muted/20 p-3 border-t text-sm">
                                            <table className="w-full">
                                              <thead>
                                                <tr className="text-xs text-muted-foreground border-b border-muted">
                                                  <th className="text-left font-medium pb-2">
                                                    Component
                                                  </th>
                                                  <th className="text-right font-medium pb-2">
                                                    Net Charge
                                                  </th>
                                                  <th className="text-right font-medium pb-2">
                                                    Paid
                                                  </th>
                                                  <th className="text-right font-medium pb-2">
                                                    Payable
                                                  </th>
                                                </tr>
                                              </thead>
                                              <tbody>
                                                {charge.items.map(
                                                  (item: any) => {
                                                    const amt = parseFloat(
                                                      item.amount,
                                                    );
                                                    const paid = parseFloat(
                                                      item.paidAmount,
                                                    );
                                                    const due = amt - paid;
                                                    return (
                                                      <tr
                                                        key={item.id}
                                                        className="border-b border-muted/50 last:border-0"
                                                      >
                                                        <td className="py-2 text-muted-foreground">
                                                          {item.component
                                                            ?.name || "Fee"}
                                                        </td>
                                                        <td className="py-2 text-right font-medium">
                                                          {formatCurrency(amt)}
                                                        </td>
                                                        <td className="py-2 text-right text-emerald-600 dark:text-emerald-400 font-medium">
                                                          {formatCurrency(paid)}
                                                        </td>
                                                        <td
                                                          className={`py-2 text-right font-semibold ${due > 0 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}
                                                        >
                                                          {formatCurrency(due)}
                                                        </td>
                                                      </tr>
                                                    );
                                                  },
                                                )}
                                              </tbody>
                                            </table>
                                          </div>
                                        )}
                                    </div>
                                  );
                                },
                              )}
                            </div>
                          ) : (
                            <p className="text-sm text-muted-foreground text-center py-8 border rounded-lg bg-muted/20">
                              No fee dues found.
                            </p>
                          )}

                          <h4 className="text-sm font-bold mt-6">
                            Recent Transactions
                          </h4>
                          {detailsModal.student.paymentTxs &&
                          detailsModal.student.paymentTxs.length > 0 ? (
                            <div className="space-y-3 mt-3">
                              {detailsModal.student.paymentTxs.map(
                                (tx: any) => (
                                  <div
                                    key={tx.id}
                                    className="flex justify-between items-center p-3 border rounded-lg hover:border-violet-300 dark:hover:border-violet-700 transition-colors"
                                  >
                                    <div>
                                      <p className="text-sm font-medium">
                                        {tx.receiptNo}
                                      </p>
                                      <p className="text-xs text-muted-foreground">
                                        {new Date(tx.date).toLocaleDateString()}{" "}
                                        · {tx.method}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-3">
                                      <div className="text-right">
                                        <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                                          {formatCurrency(
                                            parseFloat(tx.amount),
                                          )}
                                        </p>
                                      </div>
                                      {(() => {
                                        const isPartial = tx.allocations?.some(
                                          (a: any) =>
                                            a.chargeItem?.charge?.status !==
                                              "PAID" &&
                                            a.chargeItem?.status !== "PAID",
                                        );
                                        return (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handlePrintPastReceipt(
                                                tx.receiptNo,
                                              )
                                            }
                                            disabled={
                                              receiptModal.loadingReceiptNo ===
                                              tx.receiptNo
                                            }
                                            className={`p-2 rounded-lg border transition-colors flex items-center gap-1 text-xs font-medium cursor-pointer ${
                                              isPartial
                                                ? "hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                                                : "hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800"
                                            }`}
                                            title={
                                              isPartial
                                                ? "Print Dues Invoice"
                                                : "Print Receipt"
                                            }
                                          >
                                            {receiptModal.loadingReceiptNo ===
                                            tx.receiptNo ? (
                                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            ) : (
                                              <Printer className="w-3.5 h-3.5" />
                                            )}
                                            <span className="hidden sm:inline">
                                              {isPartial
                                                ? "Invoice"
                                                : "Receipt"}
                                            </span>
                                          </button>
                                        );
                                      })()}
                                    </div>
                                  </div>
                                ),
                              )}
                            </div>
                          ) : (
                            <p className="text-sm text-muted-foreground text-center py-8 border rounded-lg bg-muted/20 mt-3">
                              No recent transactions found.
                            </p>
                          )}
                        </div>
                      ),
                    },
                    {
                      key: "fee-plan",
                      label: "Fee Plan",
                      children: (
                        <div className="max-h-[65vh] overflow-y-auto pr-1">
                          <StudentFeePlanPanel
                            student={detailsModal.student}
                            canEdit={canWaiveFees}
                          />
                        </div>
                      ),
                    },
                    {
                      key: "4",
                      label: "Performance",
                      children: (
                        <StudentPerformanceTab
                          student={detailsModal.student}
                          onViewReportCard={handleViewReportCard}
                          loadingReportCard={reportCardModal.loading}
                        />
                      ),
                    },
                  ]}
                />
              );
            })()
          ) : null}
        </Modal>

        {reportCardModal.open && (
          <ReportCardModal
            isOpen={reportCardModal.open}
            onClose={() =>
              setReportCardModal({ open: false, loading: false, data: null })
            }
            reportCard={reportCardModal.data}
            zIndex={1200}
          />
        )}

        <FeeReceiptModal
          isOpen={receiptModal.open}
          onClose={() =>
            setReceiptModal({ open: false, loadingReceiptNo: null, data: null })
          }
          receiptData={receiptModal.data}
        />
      </div>
    </ConfigProvider>
  );
}
