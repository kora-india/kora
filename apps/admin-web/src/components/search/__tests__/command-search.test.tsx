// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ROLE_DEFAULT_PERMISSIONS, UserRole } from "@schoolos/types";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  searchSchool: vi.fn(),
  getFeeReceiptDetails: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }));
vi.mock("@/lib/actions/search", () => ({ searchSchool: mocks.searchSchool }));
vi.mock("@/lib/actions/fee-allocator", () => ({
  getFeeReceiptDetails: mocks.getFeeReceiptDetails,
}));
vi.mock("@/components/fees/fee-receipt-modal", () => ({
  FeeReceiptModal: ({ isOpen, receiptData }: any) =>
    isOpen ? <div role="dialog">Receipt {receiptData.receiptNo}</div> : null,
}));

import { CommandSearch } from "../command-search";

const hits = [
  {
    kind: "student",
    id: "s1",
    title: "Priyanka Sharma",
    detail: "Class 5 A · Adm. ADM-1",
    href: "/students?q=ADM-1&student=s1",
  },
  {
    kind: "receipt",
    id: "p1",
    title: "Receipt RCP-0042",
    detail: "₹1,500.00 · Priyanka Sharma",
    receiptNo: "RCP-0042",
  },
];

function open(props: Partial<Parameters<typeof CommandSearch>[0]> = {}) {
  const onOpenChange = vi.fn();
  render(
    <CommandSearch
      open
      onOpenChange={onOpenChange}
      role={UserRole.SCHOOL_ADMIN}
      hasSchool
      {...props}
    />,
  );
  return { onOpenChange, input: screen.getByRole("combobox") };
}
const options = () => screen.getAllByRole("option").map((o) => o.textContent);
const selected = () =>
  screen.getAllByRole("option").find((o) => o.ariaSelected === "true")
    ?.textContent;

// Browsers have it; jsdom doesn't.
Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  mocks.searchSchool.mockResolvedValue({ hits });
});

describe("the search box", () => {
  it("offers pages before anything is typed", () => {
    open();
    expect(screen.getByRole("group", { name: "Go to" })).toBeTruthy();
    expect(options()[0]).toContain("Dashboard");
    expect(mocks.searchSchool).not.toHaveBeenCalled();
  });

  it("finds records, grouped, and opens the chosen one with the keyboard", async () => {
    const { onOpenChange, input } = open();
    fireEvent.change(input, { target: { value: "Prianka" } });
    await screen.findByText("Priyanka Sharma");
    expect(mocks.searchSchool).toHaveBeenCalledWith("Prianka");
    expect(screen.getByRole("group", { name: "Students" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Receipts" })).toBeTruthy();

    // The first result is chosen; Enter opens it.
    expect(selected()).toContain("Priyanka Sharma");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(selected()).toContain("Receipt RCP-0042");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mocks.push).toHaveBeenCalledWith("/students?q=ADM-1&student=s1");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("puts a page first when its name is what was typed", async () => {
    mocks.searchSchool.mockResolvedValue({ hits: [] });
    const { input } = open();
    fireEvent.change(input, { target: { value: "fee plan" } });
    await waitFor(() => expect(mocks.searchSchool).toHaveBeenCalled());
    expect(options()[0]).toContain("Fee Plan");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(mocks.push).toHaveBeenCalledWith("/fees?tab=plan");
  });

  it("opens a receipt in place", async () => {
    mocks.getFeeReceiptDetails.mockResolvedValue({
      success: true,
      data: { receiptNo: "RCP-0042" },
    });
    const { onOpenChange, input } = open();
    fireEvent.change(input, { target: { value: "0042" } });
    fireEvent.click(await screen.findByText("Receipt RCP-0042"));
    await waitFor(() =>
      expect(mocks.getFeeReceiptDetails).toHaveBeenCalledWith("RCP-0042"),
    );
    expect(
      await screen.findByText("Receipt RCP-0042", {
        selector: "div[role=dialog]",
      }),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("shows only pages a person can open", () => {
    open({
      role: UserRole.ACCOUNTANT,
      permissions: ROLE_DEFAULT_PERMISSIONS[UserRole.ACCOUNTANT],
    });
    const input = screen.getByRole("combobox");
    expect(input.getAttribute("placeholder")).toBe(
      "Search students, receipts and pages…",
    );
    fireEvent.change(input, { target: { value: "team" } });
    expect(screen.queryByText("Team & Access")).toBeNull();
  });

  it("searches only pages without a school", () => {
    const { input } = open({ role: UserRole.SUPER_ADMIN, hasSchool: false });
    fireEvent.change(input, { target: { value: "schools" } });
    expect(options()[0]).toContain("Schools");
    expect(mocks.searchSchool).not.toHaveBeenCalled();
  });

  it("says so when nothing matches", async () => {
    mocks.searchSchool.mockResolvedValue({ hits: [] });
    const { input } = open();
    fireEvent.change(input, { target: { value: "qqqq" } });
    expect(await screen.findByText(/Nothing matches/)).toBeTruthy();
  });

  it("ignores an answer that arrives after a newer search", async () => {
    let first!: (v: unknown) => void;
    mocks.searchSchool
      .mockImplementationOnce(() => new Promise((r) => (first = r)))
      .mockResolvedValueOnce({ hits: [hits[1]] });
    const { input } = open();
    fireEvent.change(input, { target: { value: "Pri" } });
    await waitFor(() => expect(mocks.searchSchool).toHaveBeenCalledTimes(1));
    fireEvent.change(input, { target: { value: "0042" } });
    await screen.findByText("Receipt RCP-0042");
    first({ hits: [hits[0]] });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Priyanka Sharma")).toBeNull();
  });
});
