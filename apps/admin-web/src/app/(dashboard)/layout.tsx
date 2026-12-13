import { auth } from "@schoolos/auth";
import { redirect } from "next/navigation";
import { prisma } from "@schoolos/db";
import { brandStyleSheet, colorModeOf, themeColorOf } from "@schoolos/types";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { PageTransition } from "@/components/layout/page-transition";
import { MobileNavProvider } from "@/components/layout/mobile-nav";
import { BrandProvider } from "@/components/layout/brand";
import { ColorModeSync } from "@/components/layout/color-mode";
import { TourProvider } from "@/components/tour/tour-provider";
import { getPlanCatalog } from "@/lib/plan-catalog";
import { getPlan } from "@/lib/plans";
import { getPermissions } from "@/lib/auth-guard";

export default async function DashboardRootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const user = session.user;

  const schoolId = user.schoolId;

  // Redirect to setup if SCHOOL_ADMIN doesn't have a school
  if (user.role === "SCHOOL_ADMIN" && !schoolId) {
    redirect("/setup");
  }

  let schoolName = "";
  let schoolPlan = "";
  let themeColor = themeColorOf(null);
  let subscriptionEvaluation = null;

  if (schoolId) {
    const school = await prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        isActive: true,
        name: true,
        plan: true,
        themeColor: true,
        subscription: true,
      },
    });

    if (school) {
      schoolName = school.name;
      schoolPlan = school.plan;
      themeColor = themeColorOf(school.themeColor);

      if (user.role !== "SUPER_ADMIN") {
        if (!school.isActive) {
          redirect("/suspended");
        }

        const { evaluateSubscriptionValidity } =
          await import("@/lib/subscription");
        subscriptionEvaluation = evaluateSubscriptionValidity(
          school.subscription || { plan: school.plan },
        );

        // If subscription or trial has fully expired, redirect to renewal
        if (subscriptionEvaluation.isExpired) {
          redirect("/expired");
        }

        schoolPlan = subscriptionEvaluation.plan;
      }
    }
  }
  // The name the super admin gave the plan (U1).
  const planName = schoolPlan
    ? getPlan(await getPlanCatalog(), schoolPlan).name
    : "";

  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { colorMode: true },
  });
  const brandStyles = brandStyleSheet(themeColor);
  const permissions = schoolId ? await getPermissions() : undefined;

  return (
    <BrandProvider color={themeColor}>
      {/* Sets the variables on <html>, so dialogs and menus, which render
          outside this layout, get the school's color too. */}
      {brandStyles && (
        <style dangerouslySetInnerHTML={{ __html: brandStyles }} />
      )}
      <ColorModeSync saved={colorModeOf(account?.colorMode)} />
      <TourProvider>
        <MobileNavProvider>
          <div className="flex h-screen bg-background overflow-hidden print:h-auto print:overflow-visible print:block print:bg-white">
            <Sidebar
              userRole={user.role}
              permissions={permissions}
              schoolName={schoolName}
              schoolPlan={schoolPlan}
              planName={planName}
            />
            <div className="flex-1 flex flex-col overflow-hidden min-w-0 print:h-auto print:overflow-visible print:block">
              <Topbar
                user={user}
                subscription={subscriptionEvaluation}
                schoolPlan={schoolPlan}
                planName={planName}
                permissions={permissions}
              />
              <main className="flex-1 overflow-y-auto w-full print:h-auto print:overflow-visible print:block print:p-0">
                <PageTransition>{children}</PageTransition>
              </main>
            </div>
          </div>
        </MobileNavProvider>
      </TourProvider>
    </BrandProvider>
  );
}
