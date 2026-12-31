import type { Locator } from "@playwright/test";
import { SEEDED } from "./env";
import {
  chooseOwnPassword,
  confirmAction,
  expect,
  expectTurnedAway,
  lastEmail,
  newContext,
  sidebarLink,
  sidebarSection,
  signIn,
  test,
  uniqueId,
} from "./helpers";

/** Sets one module's level in the access editor. */
async function setAccess(dialog: Locator, module: string, level: string) {
  const group = dialog.getByRole("radiogroup", { name: module, exact: true });
  await group.getByText(level, { exact: true }).click();
  await expect(group.getByRole("radio", { name: level })).toBeChecked();
}

test("the school admin opens fees to a teacher and closes attendance", async ({
  page,
  browser,
  baseURL,
}) => {
  const teacher = SEEDED.otherTeacher;
  await signIn(page, SEEDED.schoolAdmin.email, SEEDED.schoolAdmin.password);
  await page.goto("/settings/team");
  await page
    .getByRole("button", { name: `Edit access for ${teacher.name}` })
    .click();

  const dialog = page.getByRole("dialog");
  await setAccess(dialog, "Fees", "View");
  await setAccess(dialog, "Attendance", "None");
  await dialog.getByRole("button", { name: "Save access" }).click();
  await confirmAction(page, `Change ${teacher.name}'s access?`, "Save access");
  await expect(page.getByText(`${teacher.name}'s access saved`)).toBeVisible();

  const context = await newContext(browser, baseURL);
  const teacherPage = await context.newPage();
  await signIn(teacherPage, teacher.email, teacher.password);

  // Fees to look at, not to collect.
  await expect(
    sidebarSection(teacherPage, "Finance").getByRole("link", { name: "Fees" }),
  ).toBeVisible();
  await expect(teacherPage.getByText("Pending Fees")).toBeVisible();
  await expect(
    teacherPage.getByRole("link", { name: "Collect Fee" }),
  ).toHaveCount(0);
  await teacherPage.goto("/fees");
  await expect(
    teacherPage.getByRole("heading", { name: "Fees", exact: true }),
  ).toBeVisible();

  await expect(sidebarLink(teacherPage, "Attendance")).toHaveCount(0);
  await expectTurnedAway(teacherPage, ["/attendance"], /\/dashboard$/);
  await context.close();
});

test("a teacher can import attendance only once the admin allows it", async ({
  page,
  browser,
  baseURL,
}) => {
  const context = await newContext(browser, baseURL);
  const teacherPage = await context.newPage();
  await signIn(teacherPage, "rahul@test-dps.com", "test1234");
  await teacherPage.goto("/attendance");
  await expect(
    teacherPage.getByRole("heading", { name: "Attendance", exact: true }),
  ).toBeVisible();
  await expect(
    teacherPage.getByRole("button", { name: "Import Attendance" }),
  ).toHaveCount(0);

  await signIn(page, SEEDED.schoolAdmin.email, SEEDED.schoolAdmin.password);
  await page.goto("/settings/team");
  await page
    .getByRole("button", { name: "Edit access for Rahul Verma" })
    .click();
  const dialog = page.getByRole("dialog");

  // An import saves attendance, so it can't go further than marking does.
  await setAccess(dialog, "Attendance", "View");
  await setAccess(dialog, "Attendance import", "Manage");
  await expect(dialog.getByRole("alert")).toContainText(
    "Attendance import needs Attendance set to Manage",
  );
  await expect(
    dialog.getByRole("button", { name: "Save access" }),
  ).toBeDisabled();

  await setAccess(dialog, "Attendance", "Manage");
  await dialog.getByRole("button", { name: "Save access" }).click();
  await confirmAction(page, "Change Rahul Verma's access?", "Save access");
  await expect(page.getByText("Rahul Verma's access saved")).toBeVisible();

  // Allowed, but only for their own sections, and this teacher has none.
  await teacherPage.reload();
  await teacherPage.getByRole("button", { name: "Import Attendance" }).click();
  await expect(
    teacherPage.getByRole("dialog").getByText(/no class sections/),
  ).toBeVisible();
  await context.close();
});

test("the access dialog stays in place while a module low in the list changes", async ({
  page,
}, testInfo) => {
  await signIn(page, SEEDED.schoolAdmin.email, SEEDED.schoolAdmin.password);
  await page.goto("/settings/team");
  await page
    .getByRole("button", { name: /^Edit access for / })
    .first()
    .click();
  const dialog = page.getByRole("dialog");

  await dialog
    .getByRole("radiogroup", { name: "Expenses" })
    .getByText("Manage", { exact: true })
    .click();

  // The list scrolls inside the dialog; the dialog itself doesn't move.
  await expect(
    dialog.getByRole("button", { name: "Save access" }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("heading", { name: /^Access for / }),
  ).toBeInViewport();
  expect(
    await dialog.evaluate((el) => ({
      scrolled: el.scrollTop,
      blankBelow: el.scrollHeight - el.clientHeight,
    })),
  ).toEqual({ scrolled: 0, blankBelow: 0 });
  await page.screenshot({ path: testInfo.outputPath("access-dialog.png") });
});

test("an accountant login gets the money pages and nothing else", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const name = "Meera Accounts";
  const email = `meera.${uniqueId()}@example.com`;
  await signIn(page, SEEDED.schoolAdmin.email, SEEDED.schoolAdmin.password);
  // One place for people: Team & access only sets what they can do.
  await page.goto("/settings/team");
  await expect(
    page.getByRole("button", { name: /Add accountant/ }),
  ).toHaveCount(0);
  await page.goto("/teachers?tab=staff");
  await page
    .locator("#tour-teachers-actions")
    .getByRole("button", { name: "Add Staff Member" })
    .click();

  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("e.g. Ramesh Kumar").fill(name);
  await dialog.getByPlaceholder("e.g. 9876543210").fill("9000000005");
  await dialog.getByRole("button", { name: "Accountant", exact: true }).click();
  await dialog.getByLabel("Email", { exact: true }).fill(email);
  await expect(
    dialog.getByRole("checkbox", { name: /Let them sign in to Kora/ }),
  ).toBeChecked();
  await page.screenshot({ path: testInfo.outputPath("add-accountant.png") });
  await dialog.getByRole("button", { name: "Add Staff", exact: true }).click();
  await expect(dialog.getByText("Accountant added")).toBeVisible();
  await expect(
    dialog.getByText(`We've emailed the sign-in details to ${email}`),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Show password" }).click();
  const password = (await dialog.getByTestId("temp-password").textContent())!;
  // The accountant gets the same details by email.
  const welcome = await lastEmail(email, /^Your Kora login for /);
  expect(welcome.subject).toBe(`Your Kora login for ${SEEDED.school}`);
  expect(welcome.html).toContain(password);
  await dialog.getByRole("button", { name: "Done" }).click();
  const card = page.getByRole("main").locator("div", { hasText: name }).last();
  await expect(card).toBeVisible();
  await expect(
    page.getByRole("main").getByText("Signs in to Kora"),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("staff.png") });
  await page.goto("/settings/team");
  await expect(page.getByRole("main").getByText(name)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("team.png") });

  const context = await newContext(browser, baseURL);
  const accountant = await context.newPage();
  // The temporary password opens nothing but the page that replaces it.
  await signIn(accountant, email, password.trim(), /\/change-password$/);
  await expectTurnedAway(accountant, ["/fees"], /\/change-password$/);
  const api = await accountant.request.get("/api/students");
  expect(api.status()).toBe(403);
  await chooseOwnPassword(accountant, password.trim(), "Meera-own-pass-1");

  for (const link of ["Fees", "Expenses", "Ledger", "Transport", "Students"]) {
    await expect(sidebarLink(accountant, link)).toBeVisible();
  }
  for (const link of [
    "Attendance",
    "Notices",
    "Teachers / Staff",
    "Analytics",
  ]) {
    await expect(sidebarLink(accountant, link)).toHaveCount(0);
  }
  await expect(
    accountant.getByRole("link", { name: "Collect Fee" }),
  ).toBeVisible();

  await expectTurnedAway(
    accountant,
    ["/attendance", "/notices", "/teachers", "/analytics"],
    /\/dashboard$/,
  );
  // Team & access is the school admin's alone.
  await expectTurnedAway(
    accountant,
    ["/settings/team"],
    /\/settings\/school-profile$/,
  );
  // So is the activity log: the ledger shows them its transactions only.
  await expectTurnedAway(accountant, ["/ledger?tab=activity"], /\/ledger$/);
  await expect(accountant.getByRole("link", { name: "Activity" })).toHaveCount(
    0,
  );
  // Importing balances changes what parents owe: school admins only.
  await accountant.goto("/fees");
  await expect(
    accountant.getByRole("heading", { name: "Fees", exact: true }),
  ).toBeVisible();
  await expect(
    accountant.getByRole("button", { name: "Import Balances" }),
  ).toHaveCount(0);
  await expect(
    accountant.getByRole("button", { name: "Import Fee History" }),
  ).toHaveCount(0);

  // They take payments. Fee setup is theirs to see, not to change.
  const viewOnly = accountant.getByText(
    "You can view this, but only a school admin can change it.",
  );
  await expect(viewOnly).toHaveCount(0);
  await expect(
    accountant.getByPlaceholder("Search student by name or roll number..."),
  ).toHaveCount(1);

  const main = accountant.getByRole("main");
  await accountant.goto("/fees?tab=plan");
  await expect(viewOnly).toBeVisible();
  await expect(
    main.getByRole("textbox", { name: /^Tuition Fee for / }).first(),
  ).toBeDisabled();
  await expect(main.locator("input:not(:disabled)")).toHaveCount(0);
  for (const change of [/^Edit /, "Add fee head", "Copy from another year"]) {
    await expect(main.getByRole("button", { name: change })).toHaveCount(0);
  }
  await accountant.screenshot({ path: testInfo.outputPath("fee-plan.png") });

  await accountant.goto("/fees?tab=rules");
  await expect(viewOnly).toBeVisible();
  await expect(main.locator("input:disabled").first()).toBeVisible();
  await expect(main.locator("input:not(:disabled)")).toHaveCount(0);
  await expect(
    main.getByRole("button", { name: "Save", exact: true }),
  ).toHaveCount(0);
  await accountant.screenshot({ path: testInfo.outputPath("fee-rules.png") });

  await accountant.goto("/fees?tab=bills");
  await expect(viewOnly).toBeVisible();
  await expect(main.locator('button[type="submit"]')).toBeDisabled();
  await accountant.screenshot({ path: testInfo.outputPath("bills.png") });
  await context.close();
});
