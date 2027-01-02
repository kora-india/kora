"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@schoolos/db";
import { getSuperAdminSession } from "@/lib/actions/super-admin";
import { BUSINESS } from "@/components/landing/landing-content";
import { toRow } from "@/lib/enquiries";
import { emailEnquirySoon } from "@/lib/enquiry-email";
import { EnquirySchema } from "@/lib/enquiry-input";
import { clientIpFromHeaders } from "@/lib/ip";
import { logger } from "@/lib/logger";
import { enquiryRatelimit } from "@/lib/ratelimit";

type Result = { success: true; error?: undefined } | { error: string };

/** Saves the website's "Book a demo" form. Anyone can call this. */
export async function sendEnquiry(data: unknown): Promise<Result> {
  const parsed = EnquirySchema.safeParse(data);
  if (!parsed.success) return { error: parsed.error.errors[0].message };
  const { leaveEmpty, studentCount, ...enquiry } = parsed.data;

  // A program filled in the hidden field. It hears that all went well, so it
  // has no reason to try again another way.
  if (leaveEmpty) {
    logger.info("Enquiry dropped: the hidden field was filled in");
    return { success: true };
  }

  try {
    const ip = clientIpFromHeaders(await headers());
    const limit = await enquiryRatelimit.limit(`enquiry:${ip}`);
    if (!limit.success) {
      return {
        error: `We've had several requests from your network. Please call us on ${BUSINESS.phone}.`,
      };
    }
  } catch (e) {
    // A school's request matters more than the limit.
    logger.warn("Failed to check the enquiry rate limit", { err: String(e) });
  }

  const saved = await prisma.enquiry.create({
    data: {
      name: enquiry.name,
      schoolName: enquiry.schoolName,
      phone: enquiry.phone,
      email: enquiry.email || null,
      city: enquiry.city || null,
      studentCount: Number(studentCount) || null,
      message: enquiry.message || null,
    },
  });
  emailEnquirySoon(toRow(saved));
  return { success: true };
}

function refreshEnquiries() {
  revalidatePath("/enquiries");
  revalidatePath("/dashboard");
}

export async function setEnquiryContacted(
  id: string,
  contacted: boolean,
): Promise<Result> {
  if (!(await getSuperAdminSession())) return { error: "Unauthorized" };
  const { count } = await prisma.enquiry.updateMany({
    where: { id: String(id) },
    data: { contactedAt: contacted ? new Date() : null },
  });
  if (count === 0) return { error: "This enquiry was already deleted" };
  refreshEnquiries();
  return { success: true };
}

export async function deleteEnquiry(id: string): Promise<Result> {
  if (!(await getSuperAdminSession())) return { error: "Unauthorized" };
  await prisma.enquiry.deleteMany({ where: { id: String(id) } });
  refreshEnquiries();
  return { success: true };
}
