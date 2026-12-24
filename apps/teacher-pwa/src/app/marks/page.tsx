import { auth } from "@schoolos/auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { CheckCircle, ChevronRight, Lock } from "lucide-react";
import { can } from "@schoolos/types";
import { BottomNav } from "@/components/layout/bottom-nav";
import { MarksNotice } from "@/components/marks/marks-notice";
import { getPermissions } from "@/lib/permissions";
import { schoolHasFeature } from "@/lib/school-features";
import { getMarkableExams, type MarkableExam } from "@/lib/marks-subjects";

export const metadata = { title: "Marks" };
export const dynamic = "force-dynamic";

function ExamCard({ exam }: Readonly<{ exam: MarkableExam }>) {
  return (
    <section>
      <div className="flex items-baseline justify-between gap-2 px-1 mb-2">
        <h2 className="text-sm font-semibold">
          {exam.examName}{" "}
          <span className="font-normal text-muted-foreground">
            {exam.academicYear}
          </span>
        </h2>
        {exam.isPublished && (
          <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Lock className="w-3 h-3" /> Results published
          </span>
        )}
      </div>
      <ul className="bg-card border rounded-2xl divide-y overflow-hidden">
        {exam.subjects.flatMap((subject) =>
          subject.sections.map((section) => {
            const done =
              section.students > 0 && section.entered >= section.students;
            const pct =
              section.students > 0
                ? Math.round((section.entered / section.students) * 100)
                : 0;
            return (
              <li key={`${subject.examSubjectId}:${section.sectionId}`}>
                <Link
                  href={`/marks/${subject.examSubjectId}?section=${section.sectionId}`}
                  className="flex items-center gap-3 px-4 py-3.5 hover:bg-muted/50 active:bg-muted transition-colors"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">
                      {subject.subjectName}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {subject.className} {section.sectionName}, out of{" "}
                      {subject.maxMarks}
                    </p>
                  </div>
                  <div className="w-24 shrink-0 text-right">
                    {done ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 dark:text-green-400">
                        <CheckCircle className="w-3.5 h-3.5" /> All in
                      </span>
                    ) : (
                      <>
                        <span className="text-xs font-semibold tabular-nums">
                          {section.entered}/{section.students}
                        </span>
                        <div className="mt-1 h-1 bg-muted rounded-full overflow-hidden">
                          <div
                            className="h-full bg-violet-600 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </>
                    )}
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </Link>
              </li>
            );
          }),
        )}
      </ul>
    </section>
  );
}

async function MarksBody({
  userId,
  schoolId,
}: Readonly<{ userId: string; schoolId: string }>) {
  if (!can(await getPermissions(), "marks", "manage")) {
    return (
      <MarksNotice pose="thinking" title="Marks aren't turned on for you">
        Ask your school admin to give you access to enter marks.
      </MarksNotice>
    );
  }
  if (!(await schoolHasFeature(schoolId, "EXAMS"))) {
    return (
      <MarksNotice
        pose="sleeping"
        title="Exams aren't part of your school's plan"
      >
        Your school admin can add them from the Kora admin app.
      </MarksNotice>
    );
  }
  const exams = await getMarkableExams(userId, schoolId);
  if (!exams) {
    return (
      <MarksNotice pose="thinking" title="No teacher profile for this login">
        Ask your school admin to link your login to your teacher profile.
      </MarksNotice>
    );
  }
  if (exams.length === 0) {
    return (
      <MarksNotice pose="sleeping" title="No exams to mark yet">
        When your school adds an exam for a subject you teach, it shows up here.
      </MarksNotice>
    );
  }
  return (
    <div className="p-4 space-y-5">
      {exams.map((exam) => (
        <ExamCard key={exam.examId} exam={exam} />
      ))}
    </div>
  );
}

export default async function MarksPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const user = session.user;
  if (!user.schoolId) redirect("/login");

  return (
    <div className="min-h-screen bg-background pb-20 max-w-lg mx-auto">
      <div className="sticky top-0 z-10 bg-card border-b px-4 py-3">
        <h1 className="text-sm font-bold">Marks</h1>
        <p className="text-[10px] text-muted-foreground">
          Enter exam marks for the subjects you teach
        </p>
      </div>
      <MarksBody userId={user.id} schoolId={user.schoolId} />
      <BottomNav />
    </div>
  );
}
