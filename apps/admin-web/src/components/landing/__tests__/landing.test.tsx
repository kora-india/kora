// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_PLANS } from "@/lib/plans";
import { WHATSAPP_TEMPLATES } from "@/lib/whatsapp/templates";
import { CtaBand } from "../cta-band";
import { BUSINESS, WHATSAPP_CHAT_LINK } from "../landing-content";
import { WhatsAppSection } from "../whatsapp-section";

afterEach(cleanup);

describe("the WhatsApp chat link", () => {
  it("opens a chat with the office phone, the first message typed", () => {
    const url = new URL(WHATSAPP_CHAT_LINK);
    expect(url.origin).toBe("https://wa.me");
    expect(url.pathname).toBe(`/${BUSINESS.whatsapp}`);
    expect(url.searchParams.get("text")).toBe(
      "Hi, I'd like to know more about Kora for my school.",
    );
  });

  it("uses the same number the site tells people to call", () => {
    expect(BUSINESS.phone.replace(/\D/g, "")).toBe(BUSINESS.whatsapp);
  });
});

describe("the WhatsApp section", () => {
  it("lists every message Kora sends and when it goes out", () => {
    render(<WhatsAppSection />);
    for (const { label, when } of Object.values(WHATSAPP_TEMPLATES)) {
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(screen.getByText(when)).toBeInTheDocument();
    }
  });

  it("shows the messages filled in, with no gaps or raw marks", () => {
    const { container } = render(<WhatsAppSection />);
    const text = container.textContent ?? "";
    expect(text).toContain(
      "your payment of ₹1,500 for Priya Sharma has been successfully received by Your School",
    );
    expect(text).toContain(
      "Message from Your School: Priya Sharma was marked absent on 10 Jun 2026.",
    );
    expect(text).not.toMatch(/\{\{|\*/);
  });
});

describe("the closing call to action", () => {
  it("says that the trial starts with AutoPay", () => {
    const { container } = render(<CtaBand plans={DEFAULT_PLANS} />);
    expect(container).toHaveTextContent(/set up AutoPay to start.*₹5/);
    expect(container).not.toHaveTextContent(/no payment needed/i);
  });

  it("opens the demo form, not WhatsApp", () => {
    render(<CtaBand plans={DEFAULT_PLANS} />);
    expect(screen.getByRole("link", { name: "Book a demo" })).toHaveAttribute(
      "href",
      "/demo",
    );
  });
});
