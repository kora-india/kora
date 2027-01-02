/**
 * The address reported for a visit: the page alone, without its query or
 * hash, which can carry personal details.
 *
 * A home page link may say where it was shared, like
 * koraschools.in/?from=leaflet. That visit is counted as the page
 * /from/leaflet, so Vercel's "Pages" list shows how many people each leaflet,
 * post or message brought. (Vercel reports UTM tags only on a paid add-on.)
 */
export function visitUrl(href: string): string {
  const url = new URL(href);
  const from = url.searchParams.get("from")?.toLowerCase() ?? "";
  url.search = "";
  url.hash = "";
  if (url.pathname === "/" && /^[a-z0-9-]{1,30}$/.test(from)) {
    url.pathname = `/from/${from}`;
  }
  return url.href;
}
