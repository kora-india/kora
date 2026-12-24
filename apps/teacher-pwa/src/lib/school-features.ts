import { prisma } from "@schoolos/db";
import {
  buildPlanCatalog,
  hasFeatureAccess,
  type FeatureKey,
} from "@schoolos/types/plans";

/**
 * Whether the school's plan includes `feature`, by the same catalogue and
 * rules as the admin app (a trial unlocks everything). A suspended school
 * gets nothing.
 */
export async function schoolHasFeature(
  schoolId: string,
  feature: FeatureKey,
): Promise<boolean> {
  const [school, configs, legacyLimits] = await Promise.all([
    prisma.school.findUnique({
      where: { id: schoolId },
      select: {
        isActive: true,
        plan: true,
        subscription: { select: { status: true } },
      },
    }),
    prisma.planConfig.findMany(),
    prisma.planLimit.findMany(),
  ]);
  if (!school?.isActive) return false;
  return hasFeatureAccess(
    school.plan,
    school.subscription?.status || "ACTIVE",
    feature,
    buildPlanCatalog(configs, legacyLimits),
  );
}
