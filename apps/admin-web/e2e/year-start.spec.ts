import type { Page } from "@playwright/test";
import { SEEDED } from "./env";
import { confirmAction, expect, signIn, test } from "./helpers";

/** "Class 3 · A" for a student, from the Students list. */
async function placementOf(page: Page, name: string) {
  await page.goto(`/students?q=${encodeURIComponent(name)}`);
  const row = page.getByRole("main").getByRole("row").filter({ hasText: name });
  await expect(row).toHaveCount(1);
  return (await row.getByText(/^Class \d+ · [A-Z]$/).textContent())?.trim();
}

test("the school admin promotes every class, keeps a repeater, and can undo it", async ({
  page,
}) => {
  await signIn(page, SEEDED.schoolAdmin.email, SEEDED.schoolAdmin.password);
  expect(await placementOf(page, "Rahul Kumar")).toBe("Class 3 · A");
  expect(await placementOf(page, "Aman Kumar")).toBe("Class 3 · A");

  await page.getByRole("button", { name: "Promote" }).click();
  const dialog = page.getByRole("dialog", { name: "Promote students" });
  // Each class goes to the next one; the top class graduates.
  await expect(dialog.getByLabel(/^Class 2/)).toHaveValue(/^class:/);
  await expect(
    dialog.getByLabel(/^Class 2/).locator("option:checked"),
  ).toHaveText("Class 3");
  await expect(
    dialog.getByLabel(/^Class 5/).locator("option:checked"),
  ).toHaveText("Graduates (leaves school)");

  // Aman repeats Class 3.
  await dialog.getByLabel("Find a student").fill("Aman");
  await dialog
    .getByRole("listitem")
    .filter({ hasText: "Aman Kumar" })
    .getByRole("button", { name: "Repeats the year" })
    .click();
  await expect(dialog.getByText("Aman Kumar: repeats")).toBeVisible();

  await dialog.getByRole("button", { name: "Review" }).click();
  await expect(dialog.getByText("1 student repeats their class")).toBeVisible();
  await expect(dialog.getByText(/students move up/)).toBeVisible();
  await dialog.getByRole("button", { name: /^Promote \d+ students$/ }).click();
  await confirmAction(page, "Promote students now?", "Promote");
  await expect(dialog.getByText("Promotion done")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();

  expect(await placementOf(page, "Rahul Kumar")).toBe("Class 4 · A");
  expect(await placementOf(page, "Aman Kumar")).toBe("Class 3 · A");

  // Changed your mind: undo puts everyone back.
  await page.getByRole("button", { name: "Promote" }).click();
  await dialog.getByRole("button", { name: "Undo it" }).click();
  await dialog.getByRole("button", { name: "Yes, undo it" }).click();
  await confirmAction(page, "Undo this promotion?", "Undo promotion");
  await expect(page.getByText(/^Undone: \d+ students are back/)).toBeVisible();
  await page.keyboard.press("Escape");

  expect(await placementOf(page, "Rahul Kumar")).toBe("Class 3 · A");
});

test("next year's fees start as a copy of this year's, 8% higher", async ({
  page,
}) => {
  await signIn(page, SEEDED.schoolAdmin.email, SEEDED.schoolAdmin.password);

  // Next year, not the current one yet.
  await page.goto("/settings/academic-years");
  await page.getByRole("button", { name: "Add year" }).click();
  const yearDialog = page.getByRole("dialog", { name: "Add an academic year" });
  await yearDialog.getByLabel(/^Name/).fill("2027-28");
  await yearDialog.getByLabel(/^Starts/).fill("2027-04-01");
  await yearDialog.getByLabel(/^Ends/).fill("2028-03-31");
  await yearDialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("2027-28 added")).toBeVisible();

  await page.goto("/fees?tab=plan");
  const year = page.getByLabel("Academic year");
  const tuition = page.getByRole("textbox", {
    name: "Tuition Fee for Class 2",
  });
  // The tab content fades in; for a moment the old and new copies overlap.
  await expect(year).toHaveCount(1);
  await expect(tuition).toHaveValue(/^\d+$/);
  const thisYear = Number(await tuition.inputValue());

  await year.selectOption({ label: "2027-28" });
  await expect(
    page.getByText("No fees are set for 2027-28 yet."),
  ).toBeVisible();
  await expect(tuition).toHaveValue("");
  await page.getByRole("button", { name: "Copy fees", exact: true }).click();

  const dialog = page.getByRole("dialog", {
    name: "Copy fees from another year",
  });
  await expect(
    dialog.getByLabel("Copy from").locator("option:checked"),
  ).toHaveText("2026-27");
  await expect(
    dialog.getByLabel("Copy to").locator("option:checked"),
  ).toHaveText("2027-28");
  await dialog.getByLabel("Change fees by (%)").fill("8");
  await dialog
    .getByLabel("Round new amounts to")
    .selectOption({ label: "Nearest ₹10" });
  await expect(
    dialog.getByText("3 of 3 fee lists will be copied"),
  ).toBeVisible();
  await expect(dialog.getByText(/→/).first()).toBeVisible();
  await dialog.getByRole("button", { name: "Copy 3 structures" }).click();
  await confirmAction(page, "Copy 2026-27's fees to 2027-28?", "Copy fees");

  await expect(
    page.getByText(/^Copied fees to 2027-28 for 4 classes/),
  ).toBeVisible();
  // The new year's amounts are in, 8% up; this year's are as they were.
  await expect(tuition).toHaveValue(
    String(Math.round((thisYear * 1.08) / 10) * 10),
  );
  await year.selectOption({ label: "2026-27 (current)" });
  await expect(tuition).toHaveValue(String(thisYear));
});
