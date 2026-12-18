import { auth } from "@schoolos/auth";
import { prisma } from "@schoolos/db";
import { redirect } from "next/navigation";
import { UserRole } from "@schoolos/types";
import { WhatsAppSettingsContent } from "@/components/settings/whatsapp-settings-content";
import { loadWhatsAppOverview } from "@/lib/whatsapp/overview";

export const metadata = { title: "WhatsApp" };

export default async function WhatsAppSettingsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const user = session.user;
  // Messages go to every parent in the school: school admins only.
  if (user.role !== UserRole.SCHOOL_ADMIN) redirect("/settings");
  if (!user.schoolId) redirect("/setup");

  const [overview, school] = await Promise.all([
    loadWhatsAppOverview(user.schoolId),
    prisma.school.findUniqueOrThrow({
      where: { id: user.schoolId },
      select: { name: true },
    }),
  ]);

  return (
    <WhatsAppSettingsContent overview={overview} schoolName={school.name} />
  );
}
