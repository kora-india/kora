import { unstable_cache } from "next/cache";
import { prisma } from "@schoolos/db";
import { createLogger } from "@schoolos/logger";
import {
  buildPlanCatalog,
  type LegacyLimitRow,
  type PlanCatalog,
  type PlanConfigRow,
} from "@schoolos/types/plans";

export { buildPlanCatalog, type LegacyLimitRow, type PlanConfigRow };

/**
 * The live plan catalogue (U1), on the server. Saved `plan_configs` rows
 * replace the defaults; older `plan_limits` rows still adjust the limits of
 * plans that were never saved. Cached under `PLAN_CATALOG_TAG`, which the
 * plan editor revalidates, so a saved plan shows everywhere at once.
 */

export const PLAN_CATALOG_TAG = "plan-catalog";

const logger = createLogger("plan-catalog");

const configSelect = {
  plan: true,
  name: true,
  tagline: true,
  monthlyPriceInr: true,
  yearlyPriceInr: true,
  maxStudents: true,
  maxTeachers: true,
  maxClasses: true,
  modules: true,
  benefits: true,
  popular: true,
  comingSoon: true,
} as const;

const legacySelect = {
  plan: true,
  maxStudents: true,
  maxTeachers: true,
  maxClasses: true,
} as const;

type PlanReader = Pick<typeof prisma, "planConfig" | "planLimit">;

/** Reads the saved rows, uncached (the editor reads inside its transaction). */
export async function readPlanRows(db: PlanReader = prisma) {
  const [configs, legacyLimits] = await Promise.all([
    db.planConfig.findMany({ select: configSelect }),
    db.planLimit.findMany({ select: legacySelect }),
  ]);
  return { configs, legacyLimits };
}

// The rows, not the catalogue, are cached: unlimited is Infinity in the
// catalogue, which doesn't survive the cache's JSON.
const cachedPlanRows = unstable_cache(() => readPlanRows(), ["plan-catalog"], {
  tags: [PLAN_CATALOG_TAG],
  revalidate: 300,
});

export async function getPlanCatalog(): Promise<PlanCatalog> {
  try {
    const { configs, legacyLimits } = await cachedPlanRows();
    return buildPlanCatalog(configs, legacyLimits);
  } catch (err) {
    // Not cached, so the next request tries the database again.
    logger.error({ err }, "Plan catalogue unavailable; using the defaults");
    return buildPlanCatalog([]);
  }
}
