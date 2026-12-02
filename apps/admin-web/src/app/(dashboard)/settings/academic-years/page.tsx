import { auth } from "@schoolos/auth";
import { prisma } from "@schoolos/db";
import { redirect } from "next/navigation";
import { UserRole } from "@schoolos/types";
import { AcademicYearsContent } from "@/components/settings/academic-years-content";

export const metadata = { title: "Academic Years" };

export default async function AcademicYearsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const user = session.user;
  // Changing the current year moves fees and bus routes: school admins only.
  if (user.role !== UserRole.SCHOOL_ADMIN) redirect("/settings");
  if (!user.schoolId) redirect("/setup");

  const years = await prisma.academicSession.findMany({
    where: { schoolId: user.schoolId },
    orderBy: { startDate: "desc" },
    select: {
      id: true,
      name: true,
      startDate: true,
      endDate: true,
      isCurrent: true,
    },
  });

  return (
    <AcademicYearsContent
      years={years.map((y) => ({
        ...y,
        startDate: y.startDate.toISOString(),
        endDate: y.endDate.toISOString(),
      }))}
    />
  );
}
