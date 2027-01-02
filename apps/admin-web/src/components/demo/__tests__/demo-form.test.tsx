// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ sendEnquiry: vi.fn() }));
vi.mock("@/lib/actions/enquiries", () => ({ sendEnquiry: mocks.sendEnquiry }));

import { DemoForm } from "../demo-form";

afterEach(() => {
  cleanup();
  mocks.sendEnquiry.mockReset();
});

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const send = () =>
  fireEvent.click(screen.getByRole("button", { name: "Send my details" }));
const fillIn = () => {
  type("Your name", "Rajesh Kumar");
  type("Phone number", "9876543210");
  type("School name", "Sunrise Public School");
};

describe("the demo form", () => {
  it("thanks them and repeats the number we'll call", async () => {
    mocks.sendEnquiry.mockResolvedValue({ success: true });
    render(<DemoForm />);
    fillIn();
    send();

    const thanks = await screen.findByRole("heading", {
      name: "Thank you, we have your details",
    });
    expect(thanks).toHaveFocus();
    expect(screen.getByText("9876543210")).toBeInTheDocument();
    expect(mocks.sendEnquiry).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Rajesh Kumar",
        phone: "9876543210",
        schoolName: "Sunrise Public School",
        leaveEmpty: "",
      }),
    );
  });

  it("says what's missing beside the field, and sends nothing", async () => {
    render(<DemoForm />);
    send();
    expect(await screen.findByText("Enter your name")).toBeInTheDocument();
    expect(screen.getByLabelText("Phone number")).toHaveAccessibleDescription(
      "Enter a 10-digit phone number",
    );
    expect(mocks.sendEnquiry).not.toHaveBeenCalled();
  });

  it("keeps what they typed when sending fails", async () => {
    mocks.sendEnquiry.mockRejectedValue(new Error("offline"));
    render(<DemoForm />);
    fillIn();
    send();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your details weren't sent",
    );
    expect(screen.getByLabelText("School name")).toHaveValue(
      "Sunrise Public School",
    );
  });
});
