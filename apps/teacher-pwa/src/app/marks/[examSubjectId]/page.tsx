import { auth } from "@schoolos/auth";
import { prisma } from "@schoolos/db";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { can, compareRollNumbers } from "@schoolos/types";
import { BottomNav } from "@/components/layout/bottom-nav";
import { MarksEntry } from "@/components/marks/marks-entry";
import { MarksNotice } from "@/components/marks/marks-notice";
import { getPermissions } from "@/lib/permissions";
import { schoolHasFeature } from "@/lib/school-features";
import { getMarkableExams } from "@/lib/marks-subjects";

export const metadata = { title: "Enter Marks" };
export const dynamic = "force-dynamic";

function Shell({
  title,
  subtitle,
  children,
}: Readonly<{ title: string; subtitle: string; children: React.ReactNode }>) {
  return (
    <div className="min-h-screen bg-background pb-20 max-w-lg mx-auto">
      <div className="sticky top-0 z-10 bg-card border-b px-4 py-3 flex items-center gap-3">
        <Link
          href="/marks"
          aria-label="Back to marks"
          className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-muted"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div>
          <h1 className="text-sm font-bold">{title}</h1>
          <p className="text-[10px] text-muted-foreground">{subtitle}</p>
        </div>
      </div>
      {children}
      <BottomNav />
    </div>
  );
}

export default async function EnterMarksPage(
  props: Readonly<{
    params: Promise<{ examSubjectId: string }>;
    searchParams?: Promise<{ section?: string }>;
  }>,
) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const user = session.user;
  if (!user.schoolId) redirect("/login");
  const schoolId = user.schoolId;
  const { examSubjectId } = await props.params;
  const { section: sectionParam } = (await props.searchParams) ?? {};

  if (
    !can(await getPermissions(), "marks", "manage") ||
    !(await schoolHasFeature(schoolId, "EXAMS"))
  ) {
    redirect("/marks");
  }

  // Only subjects this teacher may mark (A1), with their sections.
  const exams = (await getMarkableExams(user.id, schoolId)) ?? [];
  const exam = exams.find((e) =>
    e.subjects.some((s) => s.examSubjectId === examSubjectId),
  );
  const subject = exam?.subjects.find((s) => s.examSubjectId === examSubjectId);
  if (!exam || !subject) {
    return (
      <Shell title="Enter Marks" subtitle="Not one of your subjects">
        <MarksNotice pose="thinking" title="You can't enter marks here">
          This subject isn&apos;t one you teach, or it was removed from the
          exam.
        </MarksNotice>
      </Shell>
    );
  }

  const section =
    subject.sections.find((s) => s.sectionId === sectionParam) ??
    (subject.sections.length === 1 ? subject.sections[0] : null);
  if (!section) {
    return (
      <Shell
        title={subject.subjectName}
        subtitle={`${exam.examName}, ${subject.className}: choose a section`}
      >
        <div className="p-4 space-y-2">
          {subject.sections.map((s) => (
            <Link
              key={s.sectionId}
              href={`/marks/${examSubjectId}?section=${s.sectionId}`}
              className="bg-card border rounded-2xl p-4 flex items-center justify-between hover:bg-muted/50"
            >
              <span className="text-sm font-semibold">
                {subject.className} · Section {s.sectionName}
              </span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
                {s.entered}/{s.students}
                <ChevronRight className="w-4 h-4" />
              </span>
            </Link>
          ))}
        </div>
      </Shell>
    );
  }

  const students = await prisma.student.findMany({
    where: {
      schoolId,
      classId: subject.classId,
      sectionId: section.sectionId,
      isActive: true,
    },
    select: { id: true, name: true, rollNumber: true },
  });
  students.sort((a, b) => compareRollNumbers(a.rollNumber, b.rollNumber));
  const marks = await prisma.examMark.findMany({
    where: { examSubjectId, studentId: { in: students.map((s) => s.id) } },
    select: { studentId: true, marksObtained: true, isAbsent: true },
  });
  const existing = Object.fromEntries(
    marks.map((m) => [
      m.studentId,
      {
        marksObtained:
          m.marksObtained === null ? null : Number(m.marksObtained),
        isAbsent: m.isAbsent,
      },
    ]),
  );
  // Sent back with each save: a save can't overwrite marks changed after it.
  const loadedAt = new Date().toISOString();

  return (
    <div className="min-h-screen bg-background pb-20">
      <MarksEntry
        key={loadedAt}
        examSubjectId={examSubjectId}
        sectionId={section.sectionId}
        subjectName={subject.subjectName}
        examName={exam.examName}
        className={subject.className}
        sectionName={section.sectionName}
        maxMarks={subject.maxMarks}
        isPublished={exam.isPublished}
        students={students}
        existing={existing}
        loadedAt={loadedAt}
        backHref={
          subject.sections.length > 1 ? `/marks/${examSubjectId}` : "/marks"
        }
      />
      <BottomNav />
    </div>
  );
}
