import { VisitCounter } from "./visit-counter";

/**
 * Counts visits to a public page with Vercel Web Analytics, which sets no
 * cookies. Put it only on pages anyone can open: inside the app, addresses
 * contain student and staff ids, and the privacy policy says only public
 * pages are counted.
 *
 * Runs on the live site only, so previews, tests and local work don't count.
 */
export function SiteAnalytics() {
  if (process.env.VERCEL_ENV !== "production") return null;
  return <VisitCounter />;
}
