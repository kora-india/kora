import { auth } from "@schoolos/auth";
import { redirect } from "next/navigation";
import { UserRole } from "@schoolos/types";
import { StudentFieldsContent } from "@/components/settings/student-fields-content";
import { loadStudentFields } from "@/lib/students/extra-fields-server";

export const metadata = { title: "Student Fields" };

export default async function StudentFieldsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const user = session.user;
  // What the school records about students is the school admin's to decide.
  if (user.role !== UserRole.SCHOOL_ADMIN) redirect("/settings");
  if (!user.schoolId) redirect("/setup");

  const fields = await loadStudentFields(user.schoolId, {
    includeArchived: true,
  });
  return <StudentFieldsContent fields={fields} />;
}
