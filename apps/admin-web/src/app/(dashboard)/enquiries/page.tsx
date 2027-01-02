import { auth } from "@schoolos/auth";
import { redirect } from "next/navigation";
import { UserRole } from "@schoolos/types";
import { EnquiriesContent } from "@/components/enquiries/enquiries-content";
import { listEnquiries } from "@/lib/enquiries";

export const metadata = { title: "Enquiries" };

export default async function EnquiriesPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (session.user.role !== UserRole.SUPER_ADMIN) redirect("/dashboard");

  return <EnquiriesContent enquiries={await listEnquiries()} />;
}
