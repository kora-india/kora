import {
  expect,
  fillSchoolDetails,
  razorpayCalls,
  signUp,
  stubThirdParties,
  test,
  uniqueId,
} from "./helpers";

test("a new school signs up, sets up and lands on its dashboard", async ({
  page,
}, testInfo) => {
  await stubThirdParties(page);
  const id = uniqueId();
  const schoolName = `Sunrise School ${id}`;

  await signUp(page, {
    name: "Asha Rao",
    email: `asha.${id}@example.com`,
    password: "sunrise-password",
  });
  await fillSchoolDetails(page, schoolName);

  // 400 students: the smallest plan fits. (plan-editing.spec.ts may have
  // renamed and repriced it.) Enterprise isn't open yet.
  const smallest = page.getByRole("radio", { name: /, ₹[\d,]+ a month$/ });
  await expect(smallest.first()).toBeChecked();
  await expect(
    page.getByRole("radio", { name: "Enterprise, coming soon" }),
  ).toBeDisabled();
  await page.screenshot({
    path: testInfo.outputPath("choose-plan-monthly.png"),
    fullPage: true,
  });
  await page
    .getByRole("radiogroup", { name: "How often to pay" })
    .getByText("Yearly")
    .click();
  await expect(page.getByText(/then ₹[\d,]+ a year by AutoPay/)).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("choose-plan-yearly.png"),
    fullPage: true,
  });

  // Starting the trial opens Razorpay to approve AutoPay; the stub approves.
  await page.getByRole("button", { name: "Start 3-month free trial" }).click();

  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Asha");
  // Within main: while the page streams in, a hidden copy can sit elsewhere.
  await expect(
    page.getByRole("main").getByText(`${schoolName} ·`),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /\w+ trial · \d+d left/ }),
  ).toBeVisible();

  // AutoPay first charges, yearly, when the 3-month trial ends.
  const calls = await razorpayCalls();
  const created = calls.findLast((c) => c.path === "/v1/subscriptions");
  const plan = calls.findLast(
    (c) => c.path === "/v1/plans" && c.body.period === "yearly",
  );
  expect(plan?.body.item.currency).toBe("INR");
  const startsIn = (created!.body.start_at * 1000 - Date.now()) / 86_400_000;
  expect(startsIn).toBeGreaterThan(88);
  expect(startsIn).toBeLessThan(93);

  // Onboarding ends by asking how to bring the students in.
  const panel = page.getByRole("region", { name: "Add your students" });
  await expect(panel.getByText("6 fee heads")).toBeVisible();
  await expect(
    panel.getByRole("button", { name: /^Import students only/ }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: /^Import students with fee history/ }),
  ).toBeVisible();

  await page.screenshot({ path: testInfo.outputPath("add-students.png") });

  // Skipped, the same choice waits on the Students page.
  await panel.getByRole("button", { name: /^Skip for now/ }).click();
  await expect(panel).toHaveCount(0);
  await page.goto("/students");
  await expect(
    page
      .getByRole("main")
      .getByRole("button", { name: /^Import students with fee history/ }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("no-students.png") });
});
