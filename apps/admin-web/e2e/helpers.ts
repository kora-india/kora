import {
  test as base,
  expect,
  type Browser,
  type Page,
} from "@playwright/test";
import { MAILBOX_URL, RAZORPAY, RAZORPAY_FAKE_URL } from "./env";

export { expect };

/**
 * A made-up client address. The app limits sign-ins to 15 per address per 15
 * minutes (packages/auth), failed ones included, and reads the address from
 * X-Forwarded-For; giving each browser its own keeps tests from sharing one
 * limit, as real users do.
 */
const clientAddress = () =>
  `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 254) + 1).join(".")}`;

/** Playwright's test, with each test's browser on its own client address. */
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.setExtraHTTPHeaders({ "x-forwarded-for": clientAddress() });
    await use(context);
  },
});

/** A second, signed-out browser for the same test (its own address too). */
export function newContext(browser: Browser, baseURL: string | undefined) {
  return browser.newContext({
    baseURL,
    extraHTTPHeaders: { "x-forwarded-for": clientAddress() },
  });
}

/** Different on every attempt, so a retry never collides with its first try. */
export const uniqueId = () =>
  Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);

/**
 * Razorpay Checkout, stubbed: opening it approves the AutoPay mandate at
 * once, signed as Razorpay signs it, and calls the page's handler.
 */
const checkoutStub = `
window.Razorpay = function (options) {
  this.open = async function () {
    if (options.key !== ${JSON.stringify(RAZORPAY.keyId)}) {
      throw new Error("Checkout key does not match the subscription key");
    }
    window.__razorpayOpened = options;
    var paymentId = "pay_e2e" + Math.random().toString(36).slice(2, 10);
    var key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(${JSON.stringify(RAZORPAY.keySecret)}),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    var mac = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(paymentId + "|" + options.subscription_id),
    );
    var signature = Array.from(new Uint8Array(mac))
      .map(function (b) { return b.toString(16).padStart(2, "0"); })
      .join("");
    options.handler({
      razorpay_payment_id: paymentId,
      razorpay_subscription_id: options.subscription_id,
      razorpay_signature: signature,
    });
  };
};`;

/** Answers the third-party calls the browser makes, which tests don't check. */
export async function stubThirdParties(page: Page) {
  await page.route("https://checkout.razorpay.com/**", (route) =>
    route.fulfill({ contentType: "text/javascript", body: checkoutStub }),
  );
  await page.route("https://api.postalpincode.in/**", (route) =>
    route.fulfill({
      json: [
        {
          Status: "Success",
          PostOffice: [
            { District: "Ranchi", State: "Jharkhand", Country: "India" },
          ],
        },
      ],
    }),
  );
}

/** The 6-digit sign-up code last emailed to `email`, from the mail catcher. */
export async function emailedCode(email: string) {
  let code = "";
  await expect
    .poll(
      async () => {
        const res = await fetch(
          `${MAILBOX_URL}/messages?to=${encodeURIComponent(email)}`,
        );
        const messages: { html: string }[] = await res.json();
        code = messages.at(-1)?.html.match(/>(\d{6})</)?.[1] ?? "";
        return code;
      },
      { message: `a sign-up code emailed to ${email}` },
    )
    .not.toBe("");
  return code;
}

/** The last email sent to `email` with a matching subject, from the mail catcher. */
export async function lastEmail(email: string, subject: RegExp) {
  let found: { subject: string; html: string } | undefined;
  await expect
    .poll(
      async () => {
        const res = await fetch(
          `${MAILBOX_URL}/messages?to=${encodeURIComponent(email)}`,
        );
        const messages: { subject: string; html: string }[] = await res.json();
        found = messages.filter((m) => subject.test(m.subject)).at(-1);
        return Boolean(found);
      },
      { message: `an email to ${email} about ${subject}` },
    )
    .toBe(true);
  return found!;
}

export interface Account {
  name: string;
  email: string;
  password: string;
}

/** Registers with the emailed code and lands on the setup wizard. */
export async function signUp(page: Page, account: Account) {
  await page.goto("/register");
  await page.getByPlaceholder("John Doe").fill(account.name);
  await page.getByPlaceholder("admin@school.edu.in").fill(account.email);
  await page.getByPlaceholder("••••••••").fill(account.password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  await expect(page.getByText("Check your email")).toBeVisible();
  await page.getByPlaceholder("000000").fill(await emailedCode(account.email));
  await page.getByRole("button", { name: "Verify & Create Account" }).click();
  await expect(page).toHaveURL(/\/setup$/);
}

/** Signs in and waits for `landing`: the dashboard, unless a test says otherwise. */
export async function signIn(
  page: Page,
  email: string,
  password: string,
  landing: RegExp = /\/dashboard$/,
) {
  await page.goto("/login");
  await page.getByPlaceholder("admin@school.edu.in").fill(email);
  await page.getByPlaceholder("••••••••").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(landing);
}

/** Says yes in the "are you sure?" dialog that important actions open. */
export async function confirmAction(
  page: Page,
  title: string | RegExp,
  button: string,
) {
  await page
    .getByRole("dialog", { name: title })
    .getByRole("button", { name: button, exact: true })
    .click();
}

/** On the forced first-sign-in page: replaces the temporary password. */
export async function chooseOwnPassword(
  page: Page,
  temporary: string,
  password: string,
) {
  await expect(page).toHaveURL(/\/change-password$/);
  await page.getByLabel("Temporary password").fill(temporary);
  // The required-field asterisk is part of each label's name.
  await page.getByLabel(/^New Password/).fill(password);
  await page.getByLabel("Confirm New Password").fill(password);
  await page.getByRole("button", { name: "Save and continue" }).click();
  await confirmAction(page, "Change your password?", "Change password");
  await expect(page).toHaveURL(/\/dashboard$/);
}

/** Fills the wizard's first three steps and stops on the plan step. */
export async function fillSchoolDetails(page: Page, schoolName: string) {
  const heading = page.getByRole("heading", { level: 1 });
  const next = page.getByRole("button", { name: "Continue", exact: true });

  await expect(heading).toHaveText("Tell us about your school");
  await page.getByLabel("School name", { exact: true }).fill(schoolName);
  await page.getByLabel("Number of students", { exact: true }).fill("400");
  await page.getByLabel("Number of staff", { exact: true }).fill("25");
  await expect(page.getByText(/ is available$/)).toBeVisible();
  await next.click();

  await expect(heading).toHaveText("Where is your school?");
  await page
    .getByLabel("Street address", { exact: true })
    .fill("12, Station Road");
  await page.getByLabel("Pincode", { exact: true }).fill("834001");
  await expect(page.getByText("Filled in Ranchi, Jharkhand")).toBeVisible();
  await page.getByLabel("Office phone", { exact: true }).fill("9876543210");
  await next.click();

  await expect(heading).toHaveText("How does your school run?");
  await page
    .getByRole("button", { name: "Select all Primary classes" })
    .click();
  await next.click();

  await expect(heading).toHaveText("Choose your plan");
}

/** Opens each path in turn and expects to be sent to `landing` instead. */
export async function expectTurnedAway(
  page: Page,
  paths: string[],
  landing: RegExp,
) {
  for (const path of paths) {
    await page.goto(path);
    await expect(page, `${path} should be refused`).toHaveURL(landing);
  }
}

export const sidebarLink = (page: Page, name: string) =>
  page.getByRole("complementary").getByRole("link", { name, exact: true });

export const sidebarSection = (page: Page, name: string) =>
  page.getByRole("complementary").getByRole("group", { name, exact: true });

/** What the app asked the fake Razorpay for, oldest first. */
export async function razorpayCalls(): Promise<
  { method: string; path: string; body: Record<string, any> }[]
> {
  const res = await fetch(`${RAZORPAY_FAKE_URL}/calls`);
  return res.json();
}
