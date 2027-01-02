import { SUPER_ADMIN } from "./env";
import {
  confirmAction,
  expect,
  lastEmail,
  newContext,
  sidebarLink,
  signIn,
  test,
  uniqueId,
} from "./helpers";

test("a demo request from the website reaches the super admin", async ({
  page,
  browser,
  baseURL,
}) => {
  const school = `Sunrise School ${uniqueId()}`;

  // A visitor, signed out, from the home page.
  await page.goto("/");
  await page.getByRole("link", { name: "Book a demo" }).first().click();
  await expect(page).toHaveURL(/\/demo$/);
  await page.getByRole("button", { name: "Send my details" }).click();
  await expect(page.getByText("Enter your name")).toBeVisible();

  await page.getByLabel("Your name").fill("Rajesh Kumar");
  await page.getByLabel("Phone number").fill("98765 43210");
  await page.getByLabel("School name").fill(school);
  await page.getByLabel("City or town").fill("Jamshedpur");
  await page.getByLabel("Number of students").fill("350");
  await page
    .getByLabel("What would you like to see or ask?")
    .fill("Can it print fee receipts?");
  await page.getByRole("button", { name: "Send my details" }).click();
  await expect(
    page.getByRole("heading", { name: "Thank you, we have your details" }),
  ).toBeVisible();

  // The super admin is emailed about it.
  const email = await lastEmail(SUPER_ADMIN.email, new RegExp(school));
  expect(email.subject).toBe(`New enquiry: ${school}`);
  expect(email.html).toContain("+91 98765 43210");
  expect(email.html).toContain("Can it print fee receipts?");

  // They see it on the dashboard and on its own page.
  const context = await newContext(browser, baseURL);
  const admin = await context.newPage();
  await signIn(admin, SUPER_ADMIN.email, SUPER_ADMIN.password);
  await expect(
    admin.getByRole("region", { name: /New enquiries/ }),
  ).toContainText(school);
  await sidebarLink(admin, "Enquiries").click();
  await expect(admin).toHaveURL(/\/enquiries$/);

  const enquiry = admin.getByRole("listitem", { name: school });
  await expect(enquiry).toContainText(
    "Rajesh Kumar · Jamshedpur · 350 students",
  );
  await expect(enquiry).toContainText("Can it print fee receipts?");
  await expect(
    enquiry.getByRole("link", { name: "+91 98765 43210" }),
  ).toHaveAttribute("href", "tel:+919876543210");

  // Contacted: it leaves New, and can be deleted.
  await enquiry.getByRole("button", { name: "Mark as contacted" }).click();
  await expect(enquiry).toHaveCount(0);
  await admin.getByRole("button", { name: /^Contacted/ }).click();
  await expect(enquiry).toBeVisible();
  await enquiry.getByRole("button", { name: /^Delete the enquiry/ }).click();
  await confirmAction(admin, "Delete this enquiry?", "Delete");
  await expect(enquiry).toHaveCount(0);
  await context.close();
});
