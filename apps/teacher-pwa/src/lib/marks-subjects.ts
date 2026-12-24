import { prisma } from "@schoolos/db";
import { teachesSubjectInClass } from "@schoolos/db/exam-marks";

export interface MarkableSection {
  sectionId: string;
  sectionName: string;
  /** Active students in the section. */
  students: number;
  /** Of those, how many have a mark or are marked absent. */
  entered: number;
}

export interface MarkableSubject {
  examSubjectId: string;
  subjectName: string;
  maxMarks: number;
  classId: string;
  className: string;
  sections: MarkableSection[];
}

export interface MarkableExam {
  examId: string;
  examName: string;
  academicYear: string;
  isPublished: boolean;
  subjects: MarkableSubject[];
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * The exam subjects this teacher may enter marks for, by the same rule as
 * saving (A1, packages/db/src/exam-marks.ts), newest exam first. Each lists
 * the sections the teacher takes it in: the whole class for a class teacher,
 * otherwise the sections of their timetable periods and assignments (all of
 * the class when none are recorded). `null` when the login has no teacher
 * record.
 */
export async function getMarkableExams(
  userId: string,
  schoolId: string,
): Promise<MarkableExam[] | null> {
  const teacher = await prisma.teacher.findFirst({
    where: { userId, schoolId },
    select: {
      id: true,
      subject: true,
      assignedClassId: true,
      assignedSectionId: true,
      assignedSections: { select: { classId: true, sectionId: true } },
      classTeacherOf: { select: { id: true } },
    },
  });
  if (!teacher) return null;

  const slots = await prisma.timetableSlot.findMany({
    where: { schoolId, teacherId: teacher.id },
    select: { classId: true, sectionId: true, subjectName: true },
  });
  const classIds = [
    ...new Set(
      [
        ...slots.map((s) => s.classId),
        ...teacher.classTeacherOf.map((c) => c.id),
        ...teacher.assignedSections.map((s) => s.classId),
        teacher.assignedClassId,
      ].filter((id): id is string => Boolean(id)),
    ),
  ];
  if (classIds.length === 0) return [];

  const examSubjects = await prisma.examSubject.findMany({
    where: { classId: { in: classIds }, exam: { schoolId } },
    select: {
      id: true,
      subjectName: true,
      maxMarks: true,
      classId: true,
      class: {
        select: {
          name: true,
          sections: {
            select: { id: true, name: true },
            orderBy: { name: "asc" },
          },
        },
      },
      exam: {
        select: { id: true, name: true, academicYear: true, isPublished: true },
      },
    },
    orderBy: [
      { exam: { startDate: "desc" } },
      { class: { grade: "asc" } },
      { order: "asc" },
      { subjectName: "asc" },
    ],
  });
  const allowed = examSubjects.filter((s) =>
    teachesSubjectInClass(teacher, slots, s.classId, s.subjectName),
  );
  if (allowed.length === 0) return [];

  const sectionsOf = (s: (typeof allowed)[number]) => {
    const all = s.class.sections;
    const wholeClass =
      teacher.classTeacherOf.some((c) => c.id === s.classId) ||
      (teacher.assignedClassId === s.classId && !teacher.assignedSectionId);
    if (wholeClass) return all;
    const ids = new Set<string>();
    for (const slot of slots) {
      if (
        slot.classId === s.classId &&
        norm(slot.subjectName) === norm(s.subjectName)
      ) {
        ids.add(slot.sectionId);
      }
    }
    if (teacher.assignedClassId === s.classId && teacher.assignedSectionId) {
      ids.add(teacher.assignedSectionId);
    }
    for (const a of teacher.assignedSections) {
      if (a.classId === s.classId && a.sectionId) ids.add(a.sectionId);
    }
    const mine = all.filter((sec) => ids.has(sec.id));
    return mine.length > 0 ? mine : all;
  };

  const sectionIds = [
    ...new Set(allowed.flatMap((s) => sectionsOf(s).map((sec) => sec.id))),
  ];
  const [studentCounts, enteredMarks] = await Promise.all([
    prisma.student.groupBy({
      by: ["sectionId"],
      where: { schoolId, isActive: true, sectionId: { in: sectionIds } },
      _count: { _all: true },
    }),
    prisma.examMark.findMany({
      where: {
        examSubjectId: { in: allowed.map((s) => s.id) },
        student: { isActive: true, sectionId: { in: sectionIds } },
        OR: [{ isAbsent: true }, { marksObtained: { not: null } }],
      },
      select: { examSubjectId: true, student: { select: { sectionId: true } } },
    }),
  ]);
  const studentsIn = new Map(
    studentCounts.map((c) => [c.sectionId, c._count._all]),
  );
  const enteredIn = new Map<string, number>();
  for (const m of enteredMarks) {
    const key = `${m.examSubjectId}:${m.student.sectionId}`;
    enteredIn.set(key, (enteredIn.get(key) ?? 0) + 1);
  }

  const exams = new Map<string, MarkableExam>();
  for (const s of allowed) {
    let exam = exams.get(s.exam.id);
    if (!exam) {
      exam = {
        examId: s.exam.id,
        examName: s.exam.name,
        academicYear: s.exam.academicYear,
        isPublished: s.exam.isPublished,
        subjects: [],
      };
      exams.set(s.exam.id, exam);
    }
    exam.subjects.push({
      examSubjectId: s.id,
      subjectName: s.subjectName,
      maxMarks: Number(s.maxMarks),
      classId: s.classId,
      className: s.class.name,
      sections: sectionsOf(s).map((sec) => ({
        sectionId: sec.id,
        sectionName: sec.name,
        students: studentsIn.get(sec.id) ?? 0,
        entered: enteredIn.get(`${s.id}:${sec.id}`) ?? 0,
      })),
    });
  }
  // Exams still open for marks first; published ones are view only.
  return [...exams.values()].sort(
    (a, b) => Number(a.isPublished) - Number(b.isPublished),
  );
}
