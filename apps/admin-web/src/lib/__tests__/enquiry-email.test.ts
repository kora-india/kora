import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import nodemailer from "nodemailer";
import type { EnquiryRow } from "../enquiries";
import { emailEnquiry } from "../enquiry-email";
import { enquiryEmailRatelimit } from "../ratelimit";

const send = vi.mocked(nodemailer.createTransport({}).sendMail);

const enquiry: EnquiryRow = {
  id: "e1",
  name: "Rajesh Kumar",
  schoolName: "Sunrise Public School",
  phone: "+91 98765 43210",
  telHref: "tel:+919876543210",
  whatsappHref: "https://wa.me/919876543210",
  email: null,
  city: "Jamshedpur",
  studentCount: 1200,
  message: null,
  contacted: false,
  receivedAt: "2 Jan 2027, 4:15 pm",
};

beforeEach(() => {
  send.mockClear();
  vi.stubEnv("SUPER_ADMIN_EMAIL", "owner@kora.test");
});
afterEach(() => vi.unstubAllEnvs());

const sent = () => send.mock.calls[0][0] as Record<string, string>;

describe("the email about a new enquiry", () => {
  it("gives the super admin what they need to call back", async () => {
    await emailEnquiry(enquiry);
    expect(send).toHaveBeenCalledTimes(1);
    expect(sent().to).toBe("owner@kora.test");
    expect(sent().subject).toBe("New enquiry: Sunrise Public School");
    for (const part of [
      "Rajesh Kumar",
      'href="tel:+919876543210"',
      "https://wa.me/919876543210",
      "Jamshedpur",
      "1,200",
      "/enquiries",
    ]) {
      expect(sent().html).toContain(part);
    }
  });

  it("leaves out what they didn't fill in", async () => {
    await emailEnquiry({ ...enquiry, city: null, studentCount: null });
    expect(sent().html).not.toMatch(/Town|Students|>Email<|null|undefined/);
  });

  it("can't be used to put a link or a second header in the email", async () => {
    await emailEnquiry({
      ...enquiry,
      schoolName: "Sunrise\r\nBcc: someone@else.test",
      message: '<a href="https://bad.test">Click</a>',
    });
    expect(sent().subject).toBe("New enquiry: Sunrise Bcc: someone@else.test");
    expect(sent().html).not.toContain('<a href="https://bad.test">');
    expect(sent().html).toContain("&lt;a href=");
  });

  it("stops at the day's limit, to keep sign-up codes going out", async () => {
    vi.mocked(enquiryEmailRatelimit.limit).mockResolvedValueOnce({
      success: false,
    } as never);
    await emailEnquiry(enquiry);
    expect(send).not.toHaveBeenCalled();
  });

  it("never fails the enquiry when the mail server does", async () => {
    send.mockRejectedValueOnce(new Error("mail server down"));
    await expect(emailEnquiry(enquiry)).resolves.toBeUndefined();
  });

  it("does nothing without an address to send to", async () => {
    vi.stubEnv("SUPER_ADMIN_EMAIL", "");
    await emailEnquiry(enquiry);
    expect(send).not.toHaveBeenCalled();
  });
});
