import {
  UserRole,
  can,
  type PermissionModule,
  type Permissions,
} from "@schoolos/types";

/** A page or tab the search box can jump to. */
export interface SearchPage {
  label: string;
  href: string;
  /** Where it sits, shown beside the label: "Fees", "Settings". */
  section?: string;
  /** Other words people use for it. */
  keywords?: string[];
  /** The module someone must be able to see. */
  module?: PermissionModule;
  /** Only these roles; the school admin's own pages, mostly. */
  roles?: UserRole[];
}

const ADMIN = [UserRole.SCHOOL_ADMIN];
const SCHOOL_ROLES = [
  UserRole.SCHOOL_ADMIN,
  UserRole.TEACHER,
  UserRole.ACCOUNTANT,
];

export const SEARCH_PAGES: SearchPage[] = [
  {
    label: "Dashboard",
    href: "/dashboard",
    keywords: ["home", "overview", "today"],
  },
  {
    label: "Analytics",
    href: "/analytics",
    keywords: ["reports", "revenue", "charts", "trends"],
    module: "analytics",
  },
  {
    label: "Students",
    href: "/students",
    keywords: ["pupils", "children", "admissions", "student list"],
    module: "students",
  },
  {
    label: "Teachers",
    href: "/teachers",
    section: "Teachers / Staff",
    keywords: ["faculty", "payroll", "salary"],
    module: "staff",
  },
  {
    label: "Staff",
    href: "/teachers?tab=staff",
    section: "Teachers / Staff",
    keywords: ["employees", "accountant", "driver", "peon", "support staff"],
    module: "staff",
  },
  {
    label: "Classes",
    href: "/classes",
    keywords: ["sections", "grades", "class teacher"],
    module: "classes",
  },
  {
    label: "Timetable",
    href: "/timetable",
    keywords: ["schedule", "periods", "time table"],
    module: "timetable",
  },
  {
    label: "Attendance",
    href: "/attendance",
    keywords: ["present", "absent", "roll call"],
    module: "attendance",
  },
  {
    label: "Assignments",
    href: "/assignments",
    keywords: ["homework", "classwork"],
    module: "assignments",
  },
  {
    label: "Exams & Results",
    href: "/exams",
    keywords: ["marks", "report card", "grades", "tests", "results"],
    module: "exams",
  },
  {
    label: "Collect fees",
    href: "/fees?tab=collect",
    section: "Fees",
    keywords: ["payment", "fee collection", "receipt", "dues", "pay"],
    module: "fees",
  },
  {
    label: "Bills",
    href: "/fees?tab=bills",
    section: "Fees",
    keywords: ["monthly bills", "generate fees", "invoices", "fee generation"],
    module: "fees",
  },
  {
    label: "Fee Plan",
    href: "/fees?tab=plan",
    section: "Fees",
    keywords: ["fee structure", "fee heads", "concessions", "discounts"],
    module: "fees",
  },
  {
    label: "Fee Rules",
    href: "/fees?tab=rules",
    section: "Fees",
    keywords: ["late fee", "due date", "fine", "penalty"],
    module: "fees",
  },
  {
    label: "Expenses",
    href: "/expenses",
    keywords: ["spending", "bills paid", "purchases"],
    module: "expenses",
  },
  {
    label: "Ledger",
    href: "/ledger",
    keywords: ["income", "accounts", "activity log", "cash book"],
    module: "ledger",
  },
  {
    label: "Transport",
    href: "/transport",
    keywords: ["bus", "routes", "vehicles", "van", "riders"],
    module: "transport",
  },
  {
    label: "Notices",
    href: "/notices",
    keywords: ["announcements", "circulars", "notice board"],
    module: "notices",
  },
  {
    label: "School Profile",
    href: "/settings/school-profile",
    section: "Settings",
    keywords: ["logo", "address", "school details", "theme colour"],
    roles: SCHOOL_ROLES,
  },
  {
    label: "Academic Years",
    href: "/settings/academic-years",
    section: "Settings",
    keywords: ["session", "new year", "year"],
    roles: ADMIN,
  },
  {
    label: "Student Fields",
    href: "/settings/student-fields",
    section: "Settings",
    keywords: ["custom fields", "admission form", "admission number format"],
    roles: ADMIN,
  },
  {
    label: "Team & Access",
    href: "/settings/team",
    section: "Settings",
    keywords: [
      "permissions",
      "roles",
      "access",
      "logins",
      "sign out everywhere",
    ],
    roles: ADMIN,
  },
  {
    label: "WhatsApp",
    href: "/settings/whatsapp",
    section: "Settings",
    keywords: [
      "messages",
      "parents",
      "fee reminders",
      "receipts",
      "absence alerts",
      "notifications",
    ],
    roles: ADMIN,
  },
  {
    label: "Account",
    href: "/settings/account",
    section: "Settings",
    keywords: [
      "password",
      "change password",
      "devices",
      "signed in",
      "dark mode",
      "theme",
    ],
  },
];

const SUPER_ADMIN_PAGES: SearchPage[] = [
  { label: "Dashboard", href: "/dashboard", keywords: ["home", "overview"] },
  { label: "Analytics", href: "/analytics", keywords: ["reports", "revenue"] },
  { label: "Schools", href: "/schools", keywords: ["tenants", "suspend"] },
  {
    label: "Enquiries",
    href: "/enquiries",
    keywords: ["demo", "leads", "contact", "website"],
  },
  {
    label: "Subscriptions",
    href: "/subscriptions",
    keywords: ["plans", "billing", "orders"],
  },
  { label: "Ledger", href: "/ledger", keywords: ["income", "accounts"] },
  {
    label: "Platform Overview",
    href: "/settings/platform",
    section: "Settings",
    keywords: ["platform", "system"],
  },
  {
    label: "Account",
    href: "/settings/account",
    section: "Settings",
    keywords: ["password", "devices", "signed in", "dark mode", "theme"],
  },
];

/** The pages this person can open, the same ones their menu shows. */
export function pagesFor(
  role: UserRole | string,
  permissions?: Permissions,
): SearchPage[] {
  if (role === UserRole.SUPER_ADMIN) return SUPER_ADMIN_PAGES;
  return SEARCH_PAGES.filter((page) => {
    if (page.roles && !page.roles.includes(role as UserRole)) return false;
    if (!page.module || role === UserRole.SCHOOL_ADMIN) return true;
    return permissions ? can(permissions, page.module) : false;
  });
}

const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/);

/**
 * Pages matching a query, best first: the name itself, then a word in it,
 * then the other words people use for the page. `named` says whether a page's
 * own name starts with what was typed ("fee pl"), so it can lead the results.
 */
export function matchPages(
  query: string,
  pages: SearchPage[],
  limit = 6,
): { pages: SearchPage[]; named: boolean } {
  const q = query.trim().toLowerCase();
  if (!q) return { pages: pages.slice(0, limit), named: false };
  const scored: { page: SearchPage; score: number }[] = [];
  for (const page of pages) {
    const label = page.label.toLowerCase();
    const extra = [page.section ?? "", ...(page.keywords ?? [])].map((k) =>
      k.toLowerCase(),
    );
    let score = -1;
    if (label === q) score = 0;
    else if (label.startsWith(q)) score = 1;
    else if (words(label).some((w) => w.startsWith(q))) score = 2;
    else if (label.includes(q)) score = 3;
    else if (extra.some((k) => k.startsWith(q))) score = 4;
    else if (extra.some((k) => k.includes(q) || words(k).includes(q))) {
      score = 5;
    }
    if (score >= 0) scored.push({ page, score });
  }
  scored.sort((a, b) => a.score - b.score);
  return {
    pages: scored.slice(0, limit).map((s) => s.page),
    named: scored.length > 0 && scored[0].score <= 2,
  };
}
