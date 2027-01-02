/**
 * Everything the landing page claims, in one place. Each line describes what
 * the product does today (see the README's "What's included"); prices and the
 * trial come from the live plan catalogue, which the page passes in. Parent
 * portal, SMS/email and library are planned, not shipped, so they are not
 * offered here.
 */
import {
  BarChart3,
  Banknote,
  Bus,
  CalendarCheck,
  ClipboardList,
  Clock,
  MonitorSmartphone,
  Sparkles,
  Users,
  Wallet,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import {
  TRIAL_MONTHS,
  bestYearlySaving,
  formatPlanPrice,
  isAvailablePlan,
  paidPlansByPrice,
  type PlanCatalog,
} from "@/lib/plans";

export const NAV_LINKS = [
  { label: "Features", href: "/#features" },
  { label: "Modules", href: "/#modules" },
  { label: "How it works", href: "/#how-it-works" },
  { label: "Pricing", href: "/#pricing" },
  { label: "FAQ", href: "/#faq" },
];

/**
 * The legal business behind Kora, exactly as on its Udyam certificate
 * (UDYAM-JH-22-0031688). Meta's business verification for WhatsApp compares
 * the website against that certificate, so keep the name and address
 * identical to it.
 */
export const BUSINESS = {
  name: "Kora School Software",
  address:
    "01, Durga Maidan, School Road, Gamharia, Jamshedpur, Jharkhand 832108",
  /** The same address in parts, for search engines. */
  street: "01, Durga Maidan, School Road, Gamharia",
  city: "Jamshedpur",
  state: "Jharkhand",
  pin: "832108",
  phone: "+91 93047 38536",
  phoneHref: "tel:+919304738536",
  /**
   * Where people write to us; the privacy policy and terms name it. The
   * koraschools.in domain can't receive mail yet, so this is the address on
   * the Udyam certificate. Switch it to support@koraschools.in once that
   * address forwards somewhere.
   */
  email: "korahubindia@gmail.com",
  /**
   * Where schools chat with us: the office phone, digits only as wa.me wants
   * it. Not the "Kora Schools" number that messages parents; blocks or
   * reports on that one would hold up every school's messages.
   */
  whatsapp: "919304738536",
};

const WHATSAPP_OPENERS = {
  chat: "Hi, I'd like to know more about Kora for my school.",
  demo: "Hi, I'd like to see a demo of Kora for my school.",
};

/** Opens a WhatsApp chat with us, the first message already typed. */
export const whatsappLink = (about: keyof typeof WHATSAPP_OPENERS) =>
  `https://wa.me/${BUSINESS.whatsapp}?text=${encodeURIComponent(WHATSAPP_OPENERS[about])}`;

/** The plans a school can start a trial on, by name ("Basic or Pro"). */
export const trialPlanNames = (plans: PlanCatalog) => {
  const names = paidPlansByPrice(plans)
    .filter(isAvailablePlan)
    .map((p) => p.name);
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`
    : (names[0] ?? "");
};

export const MODULES: { label: string; icon: LucideIcon }[] = [
  { label: "Students & staff", icon: Users },
  { label: "Attendance", icon: CalendarCheck },
  { label: "Fees & receipts", icon: Wallet },
  { label: "Exams & report cards", icon: ClipboardList },
  { label: "Timetable", icon: Clock },
  { label: "Transport", icon: Bus },
  { label: "Payroll", icon: Banknote },
  { label: "Reports & analytics", icon: BarChart3 },
];

export const FEATURES: {
  title: string;
  description: string;
  icon: LucideIcon;
}[] = [
  {
    title: "Student & staff records",
    description:
      "Profiles, admission numbers and classes, imported from your spreadsheets.",
    icon: Users,
  },
  {
    title: "Attendance in seconds",
    description: "Teachers mark it on their phones, even without internet.",
    icon: CalendarCheck,
  },
  {
    title: "Fee collection",
    description: "Monthly fees, receipts, late fees and advance payments.",
    icon: Wallet,
  },
  {
    title: "Exams & report cards",
    description:
      "Marks entry, CBSE or letter grading, and printable report cards.",
    icon: ClipboardList,
  },
  {
    title: "Timetable",
    description: "Clash checks as you plan, or let AI draft the week for you.",
    icon: Clock,
  },
  {
    title: "Transport",
    description: "Routes, stops and bus fees, kept with each student's fees.",
    icon: Bus,
  },
];

export const facts = (
  plans: PlanCatalog,
): {
  value: string;
  label: string;
  icon: LucideIcon;
}[] => [
  {
    value: `${TRIAL_MONTHS} months`,
    label: `Free trial on ${trialPlanNames(plans)}`,
    icon: Sparkles,
  },
  {
    value: `${formatPlanPrice(paidPlansByPrice(plans)[0])}/mo`,
    label:
      bestYearlySaving(plans) > 0
        ? `Starting price, or pay yearly and save up to ${bestYearlySaving(plans)}%`
        : "Starting price, paid monthly or yearly",
    icon: Wallet,
  },
  {
    value: "3 apps",
    label: "Web dashboard, desktop app and a teacher phone app",
    icon: MonitorSmartphone,
  },
  {
    value: "Offline",
    label: "Attendance marked without internet syncs later",
    icon: WifiOff,
  },
];

export const STEPS = [
  {
    title: "Create your account",
    description:
      "Sign up with your email. We send a code to confirm it's yours.",
  },
  {
    title: "Set up your school",
    description:
      "Four short steps. We create your session, your classes and common fee heads.",
  },
  {
    title: "Bring in your people",
    description:
      "Import students and staff from a spreadsheet, and give teachers their logins.",
  },
];

export const faqs = (plans: PlanCatalog) => [
  {
    q: "Is Kora difficult to set up?",
    a: "No. After you sign up, a four-step setup asks for your school's details, classes and plan, then creates your academic session, classes and common fee heads. Add students and staff yourself or import them from a spreadsheet.",
  },
  {
    q: "Can teachers use Kora from their phones?",
    a: "Yes. Teachers get a phone app that installs from the browser on Android or iPhone. They can mark attendance and see their timetable and students. Attendance marked without internet is sent when the phone reconnects.",
  },
  {
    q: "Can I manage fees and print receipts?",
    a: "Yes. Set class-wise fees, make each month's bills automatically, collect payments with receipts, and keep track of late fees and advance payments.",
  },
  {
    q: "Does Kora send WhatsApp messages to parents?",
    a: "Yes. Kora can send payment receipts, fee reminders and absence alerts. You choose which ones to turn on. They come from Kora's WhatsApp number, named Kora Schools, and each one names your school. A parent can reply STOP at any time.",
  },
  {
    q: "Can we share notices and homework?",
    a: "Yes. Publish notices and homework for your school from the dashboard. A parent portal and SMS and email alerts are planned but not available yet.",
  },
  {
    q: "Can Kora manage school transport?",
    a: "Yes. Set up routes and stops, assign students to them, and include bus fees in their fee charges.",
  },
  {
    q: "Can several staff members use it at the same time?",
    a: "Yes. Admins, teachers and accountants each have their own login and see only the parts of Kora their role needs.",
  },
  {
    q: "Can I move our existing school data into Kora?",
    a: `Yes. Import student lists from a spreadsheet. On the ${plans.ENTERPRISE.name} plan we also help you move data from your old software.`,
  },
  {
    q: "How does the free trial work?",
    a: `Choose ${trialPlanNames(plans)} and use it free for ${TRIAL_MONTHS} months. To start, you set up AutoPay once with UPI, a card or net banking; Razorpay checks it with ₹5, which is refunded. Nothing is charged until the trial ends, then the plan renews monthly or yearly, as you chose. Turn AutoPay off anytime before that and you won't be charged.`,
  },
];
