import { prisma } from "./index";

/**
 * Marks entry rules shared by the admin app and the teacher app, so a mark
 * saved from either is checked the same way.
 */

/** What a marks save needs to know about an exam subject. */
export function findExamSubjectForMarks(
  schoolId: string,
  examSubjectId: string,
) {
  return prisma.examSubject.findFirst({
    where: { id: examSubjectId, exam: { schoolId } },
    select: {
      id: true,
      maxMarks: true,
      classId: true,
      subjectName: true,
      exam: { select: { isPublished: true, name: true } },
      class: { select: { name: true } },
    },
  });
}

export type ExamSubjectForMarks = NonNullable<
  Awaited<ReturnType<typeof findExamSubjectForMarks>>
>;

export const MARKS_LOCKED_ERROR =
  "Results for this exam are published. Unpublish the exam to change marks.";

/** What decides which subjects and classes a teacher teaches. */
export interface TeacherTeaching {
  subject: string;
  assignedClassId: string | null;
  assignedSections: { classId: string }[];
  classTeacherOf: { id: string }[];
}

/**
 * A1: a teacher enters marks only for subjects and classes they teach: a
 * timetable period of the subject in the class, class teacher of the class,
 * or their own subject in a class they are assigned to.
 */
export function teachesSubjectInClass(
  teacher: TeacherTeaching,
  slots: { classId: string; subjectName: string }[],
  classId: string,
  subjectName: string,
): boolean {
  const subject = subjectName.trim().toLowerCase();
  const hasSlot = slots.some(
    (s) =>
      s.classId === classId && s.subjectName.trim().toLowerCase() === subject,
  );
  const isClassTeacher = teacher.classTeacherOf.some((c) => c.id === classId);
  const isSubjectMatch = teacher.subject.trim().toLowerCase() === subject;
  const inClass =
    teacher.assignedClassId === classId ||
    teacher.assignedSections.some((s) => s.classId === classId);
  return hasSlot || isClassTeacher || (isSubjectMatch && inClass);
}

/** A1 for one exam subject. Throws when the login has no teacher record. */
export async function teacherMayEnterMarks(
  userId: string,
  schoolId: string,
  examSubject: { classId: string; subjectName: string },
): Promise<boolean> {
  const teacher = await prisma.teacher.findFirst({
    where: { userId, schoolId },
    select: {
      id: true,
      subject: true,
      assignedClassId: true,
      assignedSections: { select: { classId: true } },
      classTeacherOf: { select: { id: true } },
    },
  });
  if (!teacher) throw new Error("Teacher record not found");
  const slots = await prisma.timetableSlot.findMany({
    where: { schoolId, teacherId: teacher.id, classId: examSubject.classId },
    select: { classId: true, subjectName: true },
  });
  return teachesSubjectInClass(
    teacher,
    slots,
    examSubject.classId,
    examSubject.subjectName,
  );
}

export interface MarkEntryInput {
  studentId: string;
  marksObtained?: number | null;
  isAbsent?: boolean;
  /** Left out, a mark's remarks are kept as they are. */
  remarks?: string;
}

export type SaveMarksResult =
  | { success: true; savedCount: number }
  | {
      success: false;
      error: string;
      invalidStudentIds?: string[];
      conflictStudentIds?: string[];
    };

/**
 * Saves marks for one exam subject (D11). Invalid marks are rejected instead
 * of being turned into 0 or the maximum, marks can't change once results are
 * published, and with `since` (when the sheet was loaded) the save is refused
 * if someone else changed any of these students' marks after that. Throws
 * when a student isn't in the school and class, or in `sectionId` when given.
 * Permissions are the caller's to check.
 */
export async function saveExamMarks(
  schoolId: string,
  examSubject: ExamSubjectForMarks,
  entries: MarkEntryInput[],
  options: { since?: string; sectionId?: string } = {},
): Promise<SaveMarksResult> {
  if (examSubject.exam.isPublished) {
    return { success: false, error: MARKS_LOCKED_ERROR };
  }

  if (entries.length > 0) {
    const studentIds = Array.from(new Set(entries.map((e) => e.studentId)));
    const matchingStudents = await prisma.student.findMany({
      where: {
        id: { in: studentIds },
        schoolId,
        classId: examSubject.classId,
        ...(options.sectionId ? { sectionId: options.sectionId } : {}),
      },
      select: { id: true },
    });
    if (matchingStudents.length !== studentIds.length) {
      throw new Error(
        options.sectionId
          ? "One or more students are not in this section"
          : "One or more students do not belong to this school and class",
      );
    }
  }

  const maxMarks = Number(examSubject.maxMarks);
  const invalidStudentIds: string[] = [];
  const cleanEntries = entries.map((e) => {
    let marks: number | null = null;
    if (
      !e.isAbsent &&
      e.marksObtained !== null &&
      e.marksObtained !== undefined
    ) {
      const value = Number(e.marksObtained);
      const twoDecimals = Math.round(value * 100) === value * 100;
      if (
        !Number.isFinite(value) ||
        value < 0 ||
        value > maxMarks ||
        !twoDecimals
      ) {
        invalidStudentIds.push(e.studentId);
      } else {
        marks = value;
      }
    }
    return {
      studentId: e.studentId,
      marksObtained: marks,
      isAbsent: Boolean(e.isAbsent),
      remarks: e.remarks === undefined ? undefined : e.remarks.trim() || null,
    };
  });

  if (invalidStudentIds.length > 0) {
    return {
      success: false,
      error: `${invalidStudentIds.length} mark(s) are not valid. Marks must be between 0 and ${maxMarks}, with at most 2 decimals.`,
      invalidStudentIds,
    };
  }

  if (options.since) {
    const since = new Date(options.since);
    if (!isNaN(since.getTime())) {
      const changed = await prisma.examMark.findMany({
        where: {
          examSubjectId: examSubject.id,
          studentId: { in: cleanEntries.map((e) => e.studentId) },
          updatedAt: { gt: since },
        },
        select: { studentId: true, student: { select: { name: true } } },
      });
      if (changed.length > 0) {
        return {
          success: false,
          error: `Someone else changed marks for ${changed
            .map((c) => c.student.name)
            .join(
              ", ",
            )} after you opened this sheet. Reload to see their changes before saving.`,
          conflictStudentIds: changed.map((c) => c.studentId),
        };
      }
    }
  }

  await prisma.$transaction(
    cleanEntries.map((entry) =>
      prisma.examMark.upsert({
        where: {
          examSubjectId_studentId: {
            examSubjectId: examSubject.id,
            studentId: entry.studentId,
          },
        },
        update: {
          marksObtained: entry.marksObtained,
          isAbsent: entry.isAbsent,
          remarks: entry.remarks,
        },
        create: {
          examSubjectId: examSubject.id,
          studentId: entry.studentId,
          marksObtained: entry.marksObtained,
          isAbsent: entry.isAbsent,
          remarks: entry.remarks ?? null,
        },
      }),
    ),
  );

  return { success: true, savedCount: cleanEntries.length };
}
