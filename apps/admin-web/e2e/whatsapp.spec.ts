import { SEEDED } from "./env";
import { expect, expectTurnedAway, newContext, signIn, test } from "./helpers";

test("the school admin chooses which WhatsApp messages parents get", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, SEEDED.schoolAdmin.email, SEEDED.schoolAdmin.password);
  await page.goto("/settings/school-profile");
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("link", { name: "WhatsApp" })
    .click();
  await expect(page).toHaveURL(/\/settings\/whatsapp$/);
  await expect(
    page.getByRole("heading", { name: "Messages to parents" }),
  ).toBeVisible();

  // The e2e server has no WhatsApp number, so the page says so.
  await expect(page.getByRole("status")).toContainText(
    "WhatsApp number isn't connected yet",
  );
  // Each preview starts with this school's name.
  await expect(
    page.getByText(`Message from ${SEEDED.school}: we have received ₹1,500`),
  ).toBeVisible();

  const receipts = page.getByRole("checkbox", { name: "Payment receipts" });
  const absences = page.getByRole("checkbox", { name: "Absence alerts" });
  await expect(receipts).not.toBeChecked();
  const save = page.getByRole("button", { name: "Save changes" });
  await expect(save).toBeDisabled();

  await receipts.check({ force: true });
  await absences.check({ force: true });
  await save.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Save WhatsApp messages?");
  await expect(dialog).toContainText("Tell them first");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("WhatsApp settings saved")).toBeVisible();

  await page.reload();
  await expect(receipts).toBeChecked();
  await expect(absences).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "Fee due reminders" }),
  ).not.toBeChecked();
  await expect(page.getByText("No messages yet.")).toBeVisible();

  // It's the school admin's: a teacher is sent back to settings.
  const context = await newContext(browser, baseURL);
  const teacherPage = await context.newPage();
  await signIn(teacherPage, SEEDED.teacher.email, SEEDED.teacher.password);
  await expectTurnedAway(
    teacherPage,
    ["/settings/whatsapp"],
    /\/settings\/school-profile$/,
  );
  await expect(
    teacherPage
      .getByRole("navigation", { name: "Settings sections" })
      .getByRole("link", { name: "WhatsApp" }),
  ).toHaveCount(0);
  await context.close();
});
