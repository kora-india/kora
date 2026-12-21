import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import nodemailer from "nodemailer";
import { isMailConfigured, sendMail } from "../mailer";

/**
 * Production email goes through Resend's API; SMTP is the fallback the
 * end-to-end tests use. No real request leaves the test: fetch is faked.
 */
const saved = { ...process.env };
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  process.env = { ...saved };
});

const message = {
  to: "parent@example.com",
  subject: "Your code",
  html: "<p>123456</p>",
};

describe("sending with Resend", () => {
  beforeEach(() => {
    process.env.RESEND_API_KEY = "re_test_key";
    delete process.env.EMAIL_FROM;
    delete process.env.SMTP_FROM;
    delete process.env.EMAIL_REPLY_TO;
  });

  it("posts the email to Resend with the key, from Kora's address", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: "email_1" }), { status: 200 }),
    );
    const smtpSend = vi.mocked(nodemailer.createTransport({} as any).sendMail);
    smtpSend.mockClear();

    await expect(sendMail(message)).resolves.toEqual({ success: true });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers.Authorization).toBe("Bearer re_test_key");
    expect(JSON.parse(init.body)).toEqual({
      from: "Kora <no-reply@koraschools.in>",
      to: ["parent@example.com"],
      subject: "Your code",
      html: "<p>123456</p>",
    });
    // Not also sent by SMTP.
    expect(smtpSend).not.toHaveBeenCalled();
  });

  it("uses EMAIL_FROM and EMAIL_REPLY_TO when set", async () => {
    process.env.EMAIL_FROM = "Kora Schools <hello@koraschools.in>";
    process.env.EMAIL_REPLY_TO = "office@example.com";
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));

    await sendMail(message);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.from).toBe("Kora Schools <hello@koraschools.in>");
    expect(body.reply_to).toBe("office@example.com");
  });

  it("reports Resend's reason when it refuses, without throwing", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          message: "The koraschools.in domain is not verified.",
        }),
        { status: 403 },
      ),
    );

    await expect(sendMail(message)).resolves.toEqual({
      success: false,
      error: "Resend 403: The koraschools.in domain is not verified.",
    });
  });

  it("counts as configured with just the key", () => {
    delete process.env.SMTP_HOST;
    expect(isMailConfigured()).toBe(true);
  });
});

describe("without a Resend key", () => {
  it("falls back to SMTP and never calls Resend", async () => {
    process.env.RESEND_API_KEY = "";
    const smtpSend = vi.mocked(nodemailer.createTransport({} as any).sendMail);
    smtpSend.mockClear();

    await expect(sendMail(message)).resolves.toEqual({ success: true });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(smtpSend).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "parent@example.com",
        subject: "Your code",
      }),
    );
  });
});
