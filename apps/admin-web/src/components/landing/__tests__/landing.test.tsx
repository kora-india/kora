// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_PLANS } from "@/lib/plans";
import { WHATSAPP_TEMPLATES } from "@/lib/whatsapp/templates";
import { AskButton } from "../ask-button";
import { CtaBand } from "../cta-band";
import { FaqSection } from "../faq-section";
import { LandingFooter } from "../landing-footer";
import { WhatsAppSection } from "../whatsapp-section";

afterEach(cleanup);

describe("the ways to ask us something", () => {
  it("lead to the form, so every enquiry reaches the dashboard", () => {
    const { container } = render(
      <>
        <FaqSection plans={DEFAULT_PLANS} />
        <LandingFooter />
        <AskButton />
      </>,
    );
    for (const name of [
      "Send us your question",
      "Book a demo or ask a question",
      "Ask us a question",
    ]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute(
        "href",
        "/demo",
      );
    }
    expect(container.querySelector('a[href*="wa.me"]')).toBeNull();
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
