import { auth } from "@schoolos/auth";
import { redirect } from "next/navigation";
import { AppearanceCard } from "@/components/settings/appearance-card";
import { ChangePasswordContent } from "@/components/settings/change-password-content";
import { SessionsCard } from "@/components/settings/sessions-card";
import { getMySessions } from "@/lib/actions/sessions";

export const metadata = { title: "Account" };

export default async function AccountSettingsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const devices = await getMySessions();

  return (
    <div className="space-y-6">
      <AppearanceCard />
      <ChangePasswordContent />
      <SessionsCard
        tracked={"tracked" in devices && devices.tracked}
        sessions={"sessions" in devices ? devices.sessions : []}
      />
    </div>
  );
}
