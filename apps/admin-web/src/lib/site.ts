/**
 * How the public site describes itself to search engines and link previews
 * (WhatsApp, LinkedIn, Google). Keep every claim to what ships today, the
 * same rule as the landing page's own copy.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_APP_URL || "https://www.koraschools.in"
).replace(/\/$/, "");

export const SITE = {
  name: "Kora",
  /** The search result headline for the home page. */
  title: "Kora: School management software for Indian schools",
  /** The search result snippet: about 150 characters, so Google keeps it whole. */
  description:
    "Fees, attendance, exams and timetable in one simple app for Indian schools. Parents get fee receipts, reminders and absence alerts on WhatsApp.",
  /** Shorter lines for link previews, where space is tighter. */
  shareTitle: "Kora: school management, made simple",
  shareDescription:
    "Fees, attendance and exams for Indian schools in one simple app, with receipts to parents on WhatsApp. Start a free trial.",
};

/**
 * Link-preview settings. A page that sets its own `openGraph` replaces the
 * layout's whole object, so pages spread this rather than starting fresh.
 */
export const SHARE_OPEN_GRAPH = {
  type: "website" as const,
  siteName: SITE.name,
  locale: "en_IN",
  title: SITE.shareTitle,
  description: SITE.shareDescription,
};
