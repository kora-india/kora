import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { auth } from "@schoolos/auth";
import { prisma } from "@schoolos/db";
import { listEnquiries, newEnquiries } from "@/lib/enquiries";
import { enquiryRatelimit } from "@/lib/ratelimit";
import { deleteEnquiry, sendEnquiry, setEnquiryContacted } from "../enquiries";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const signedInAs = (role: string | null) =>
  vi
    .mocked(auth)
    .mockResolvedValue((role ? { user: { id: "u1", role } } : null) as never);

const form = {
  name: " Rajesh Kumar ",
  schoolName: "Sunrise Public School",
  phone: "98765 43210",
  email: "",
  city: "",
  studentCount: "",
  message: "",
};

const clear = () => prisma.enquiry.deleteMany();
beforeEach(async () => {
  await clear();
  signedInAs(null);
});
afterAll(clear);

describe("sending the demo form", () => {
  it("saves it for someone who isn't signed in", async () => {
    expect(
      await sendEnquiry({
        ...form,
        email: "rajesh@example.com",
        city: "Jamshedpur",
        studentCount: "350",
        message: "Can it print receipts?",
      }),
    ).toEqual({ success: true });

    const [saved] = await listEnquiries();
    expect(saved).toMatchObject({
      name: "Rajesh Kumar",
      schoolName: "Sunrise Public School",
      phone: "+91 98765 43210",
      telHref: "tel:+919876543210",
      whatsappHref: "https://wa.me/919876543210",
      email: "rajesh@example.com",
      city: "Jamshedpur",
      studentCount: 350,
      message: "Can it print receipts?",
      contacted: false,
    });
  });

  it("needs only a name, a school and a phone number", async () => {
    expect(await sendEnquiry(form)).toEqual({ success: true });
    expect((await listEnquiries())[0]).toMatchObject({
      email: null,
      city: null,
      studentCount: null,
      message: null,
    });
  });

  it("takes a landline, which has no WhatsApp", async () => {
    await sendEnquiry({ ...form, phone: "(0657) 223-4567" });
    expect((await listEnquiries())[0]).toMatchObject({
      phone: "(0657) 223-4567",
      telHref: "tel:06572234567",
      whatsappHref: null,
    });
  });

  it.each([
    [{ name: " " }, "Enter your name"],
    [{ schoolName: "" }, "Enter your school's name"],
    [{ phone: "98765" }, "Enter a 10-digit phone number"],
    [{ phone: "call me 9876543210" }, "Enter a 10-digit phone number"],
    [{ email: "rajesh@" }, "Check the email address"],
    [{ studentCount: "-5" }, "Enter a number, such as 350"],
    [{ message: "x".repeat(2001) }, "Keep it under 2,000 characters"],
  ])("refuses %o", async (change, message) => {
    expect(await sendEnquiry({ ...form, ...change })).toEqual({
      error: message,
    });
    expect(await prisma.enquiry.count()).toBe(0);
  });

  it("drops what a program sent, without saying so", async () => {
    expect(await sendEnquiry({ ...form, leaveEmpty: "buy now" })).toEqual({
      success: true,
    });
    expect(await prisma.enquiry.count()).toBe(0);
  });

  it("stops a network that sends too many, and gives our number", async () => {
    vi.mocked(enquiryRatelimit.limit).mockResolvedValueOnce({
      success: false,
      limit: 5,
      remaining: 0,
      reset: 0,
    } as never);
    const result = await sendEnquiry(form);
    expect(result.error).toContain("+91 93047 38536");
    expect(await prisma.enquiry.count()).toBe(0);
  });

  it("still saves it when the limit can't be checked", async () => {
    vi.mocked(enquiryRatelimit.limit).mockRejectedValueOnce(new Error("down"));
    expect(await sendEnquiry(form)).toEqual({ success: true });
    expect(await prisma.enquiry.count()).toBe(1);
  });
});

describe("the super admin's list", () => {
  it("counts who is waiting, and moves people in and out of it", async () => {
    await sendEnquiry(form);
    // Sent earlier, so that the order doesn't hang on a millisecond.
    await prisma.enquiry.updateMany({
      data: { createdAt: new Date(Date.now() - 60_000) },
    });
    await sendEnquiry({ ...form, schoolName: "Hill View School" });
    signedInAs("SUPER_ADMIN");

    const before = await newEnquiries();
    expect(before.count).toBe(2);
    expect(before.latest.map((e) => e.schoolName)).toEqual([
      "Hill View School",
      "Sunrise Public School",
    ]);

    const { id } = before.latest[0];
    expect(await setEnquiryContacted(id, true)).toEqual({ success: true });
    const after = await newEnquiries();
    expect(after.count).toBe(1);
    expect(after.latest.map((e) => e.id)).not.toContain(id);

    await setEnquiryContacted(id, false);
    expect((await newEnquiries()).count).toBe(2);
  });

  it("deletes one for good", async () => {
    await sendEnquiry(form);
    signedInAs("SUPER_ADMIN");
    const [{ id }] = await listEnquiries();
    expect(await deleteEnquiry(id)).toEqual({ success: true });
    expect(await prisma.enquiry.count()).toBe(0);
    expect((await setEnquiryContacted(id, true)).error).toBe(
      "This enquiry was already deleted",
    );
  });

  it.each([null, "SCHOOL_ADMIN", "TEACHER", "ACCOUNTANT"])(
    "can't be changed by %s",
    async (role) => {
      await sendEnquiry(form);
      const [{ id }] = await listEnquiries();
      signedInAs(role);
      expect(await setEnquiryContacted(id, true)).toEqual({
        error: "Unauthorized",
      });
      expect(await deleteEnquiry(id)).toEqual({ error: "Unauthorized" });
      expect((await listEnquiries())[0].contacted).toBe(false);
    },
  );
});
