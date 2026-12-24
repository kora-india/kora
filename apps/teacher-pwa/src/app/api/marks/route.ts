import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@schoolos/auth";
import { can } from "@schoolos/types";
import {
  findExamSubjectForMarks,
  saveExamMarks,
  teacherMayEnterMarks,
} from "@schoolos/db/exam-marks";
import { getPermissions } from "@/lib/permissions";
import { schoolHasFeature } from "@/lib/school-features";
import { logActivity } from "@/lib/activity";

const Schema = z.object({
  examSubjectId: z.string().min(1),
  sectionId: z.string().min(1),
  /** When the sheet was loaded: the save is refused if marks changed since. */
  since: z.string().optional(),
  entries: z
    .array(
      z.object({
        studentId: z.string().min(1),
        marksObtained: z.number().nullable(),
        isAbsent: z.boolean(),
      }),
    )
    .min(1, "No marks to save"),
});

/**
 * Saves a section's marks for one exam subject from the teacher app, with the
 * admin app's rules (packages/db/src/exam-marks.ts). Remarks are left as
 * they are. 4xx answers are final; 401 and 5xx can be retried later.
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const user = session.user;
  if (!user.schoolId)
    return NextResponse.json({ error: "No school" }, { status: 403 });
  const schoolId = user.schoolId;
  if (!can(await getPermissions(), "marks", "manage")) {
    return NextResponse.json(
      { error: "You don't have access to enter marks. Ask your school admin." },
      { status: 403 },
    );
  }
  if (!(await schoolHasFeature(schoolId, "EXAMS"))) {
    return NextResponse.json(
      { error: "Exams aren't part of your school's plan." },
      { status: 403 },
    );
  }

  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.errors[0]?.message ?? "Invalid marks" },
      { status: 400 },
    );
  }
  const { examSubjectId, sectionId, since, entries } = parsed.data;

  const examSubject = await findExamSubjectForMarks(schoolId, examSubjectId);
  if (!examSubject) {
    return NextResponse.json(
      { error: "Exam subject not found" },
      { status: 404 },
    );
  }

  try {
    if (!(await teacherMayEnterMarks(user.id, schoolId, examSubject))) {
      return NextResponse.json(
        {
          error: "You can only enter marks for subjects and classes you teach",
        },
        { status: 403 },
      );
    }
    const result = await saveExamMarks(schoolId, examSubject, entries, {
      since,
      sectionId,
    });
    if (!result.success) {
      return NextResponse.json(result, {
        status: result.invalidStudentIds ? 400 : 409,
      });
    }

    await logActivity(
      { id: user.id, name: user.name, role: user.role, schoolId },
      {
        action: "marks.save",
        module: "exams",
        summary: `Saved ${examSubject.subjectName} marks for ${result.savedCount} student${result.savedCount === 1 ? "" : "s"} of ${examSubject.class.name} in "${examSubject.exam.name}" from the teacher app`,
        entityType: "ExamSubject",
        entityId: examSubject.id,
      },
    );
    // The next save's `since`: this one's own changes aren't someone else's.
    return NextResponse.json({
      savedCount: result.savedCount,
      loadedAt: new Date().toISOString(),
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    // Bad input won't succeed on a retry; anything else (the database
    // unreachable) might, so it is a 500 and the phone keeps the marks.
    if (/^(Teacher record not found|One or more students)/.test(message)) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    console.error("Marks save failed", String(e));
    return NextResponse.json(
      { error: "Couldn't save marks. Try again." },
      { status: 500 },
    );
  }
}
