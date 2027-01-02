import { prisma } from "@schoolos/db";
import { formatWhatsAppNumber, toWhatsAppNumber } from "@/lib/whatsapp/phone";

/** An enquiry as the super admin's pages show it. */
export interface EnquiryRow {
  id: string;
  name: string;
  schoolName: string;
  /** "+91 98765 43210" for a mobile, otherwise as typed. */
  phone: string;
  telHref: string;
  /** Opens a chat with them; null for a landline. */
  whatsappHref: string | null;
  email: string | null;
  city: string | null;
  studentCount: number | null;
  message: string | null;
  contacted: boolean;
  /** "2 Jan 2027, 4:15 pm", in India. */
  receivedAt: string;
}

const receivedFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

type SavedEnquiry = NonNullable<
  Awaited<ReturnType<typeof prisma.enquiry.findFirst>>
>;

/**
 * Their number as a mobile, or null for a landline. Without its 0, a landline
 * like 0657 2234567 (Jamshedpur) looks just like a mobile, so a number typed
 * as 06…, 07… or 08… stays as it is. No landline code starts with 09.
 */
function mobileNumber(phone: string) {
  return /^0[678]\d{9}$/.test(phone.replace(/\D/g, ""))
    ? null
    : toWhatsAppNumber(phone);
}

export function toRow(e: SavedEnquiry): EnquiryRow {
  const mobile = mobileNumber(e.phone);
  return {
    id: e.id,
    name: e.name,
    schoolName: e.schoolName,
    phone: mobile ? formatWhatsAppNumber(mobile) : e.phone,
    telHref: `tel:${mobile ? `+${mobile}` : e.phone.replace(/[^\d+]/g, "")}`,
    whatsappHref: mobile ? `https://wa.me/${mobile}` : null,
    email: e.email,
    city: e.city,
    studentCount: e.studentCount,
    message: e.message,
    contacted: e.contactedAt !== null,
    receivedAt: receivedFormat.format(e.createdAt),
  };
}

/** Every enquiry, newest first. Only for pages that checked for the super admin. */
export async function listEnquiries(): Promise<EnquiryRow[]> {
  const enquiries = await prisma.enquiry.findMany({
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return enquiries.map(toRow);
}

/** What the dashboard shows: how many are waiting, and the latest few. */
export async function newEnquiries() {
  const where = { contactedAt: null };
  const [count, latest] = await Promise.all([
    prisma.enquiry.count({ where }),
    prisma.enquiry.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
  ]);
  return { count, latest: latest.map(toRow) };
}
