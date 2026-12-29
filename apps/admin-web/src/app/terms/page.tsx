import type { Metadata } from "next";
import Link from "next/link";
import {
  LegalContact,
  LegalPage,
  LegalSection,
} from "@/components/legal/legal-page";
import { BUSINESS } from "@/components/landing/landing-content";
import { TRIAL_MONTHS } from "@/lib/plans";
import { GRACE_PERIOD_DAYS } from "@/lib/subscription";
import { SHARE_OPEN_GRAPH } from "@/lib/site";

export const metadata: Metadata = {
  title: "Terms of service",
  description: `The terms for schools using Kora, the school management software by ${BUSINESS.name}.`,
  alternates: { canonical: "/terms" },
  openGraph: {
    ...SHARE_OPEN_GRAPH,
    title: "Kora terms of service",
    url: "/terms",
  },
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of service"
      updated="25 December 2026"
      intro={
        <p>
          These terms are an agreement between {BUSINESS.name}{" "}
          (&ldquo;Kora&rdquo;, &ldquo;we&rdquo;) and the school that creates a
          Kora account (&ldquo;the school&rdquo;, &ldquo;you&rdquo;). By
          creating an account or using Kora, you accept them on the
          school&apos;s behalf and confirm you are allowed to do so.
        </p>
      }
    >
      <LegalSection id="service" title="1. The service">
        <p>
          Kora is online software for running a school: students, staff, fees,
          attendance, exams, timetable, transport, notices and payroll, with a
          web app, a teacher app and a desktop app. Features vary by plan, as
          shown on our <Link href="/#pricing">pricing</Link>. We improve Kora
          over time and may change or retire features; if we remove something a
          paid plan depends on, we will tell you in advance.
        </p>
      </LegalSection>

      <LegalSection id="accounts" title="2. Accounts">
        <ul>
          <li>
            The person who creates the account is the school&apos;s admin. The
            admin decides who else gets access and what each person can see and
            do, and is responsible for removing access when someone leaves.
          </li>
          <li>
            Keep passwords private. You are responsible for what happens under
            your school&apos;s accounts. Tell us straight away if you think one
            has been misused.
          </li>
          <li>Give accurate details when you sign up and keep them current.</li>
        </ul>
      </LegalSection>

      <LegalSection id="plans" title="3. Trial, plans and payment">
        <ul>
          <li>
            New schools get a free {TRIAL_MONTHS}-month trial of the plan they
            choose. To start it, the school admin sets up AutoPay, a recurring
            payment mandate, through Razorpay with UPI, a card or net banking.
            Razorpay checks the mandate with a ₹5 payment, which is refunded.
          </li>
          <li>
            When the trial ends, AutoPay charges the plan&apos;s price in
            advance, every month or every year as you chose. Prices are on our
            website and include any taxes shown at checkout.
          </li>
          <li>
            You can turn off AutoPay at any time from Plan &amp; billing in
            Kora, or from your UPI app. No further charges are made, and the
            account keeps working until the end of the trial or the period
            already paid for. It then stops until AutoPay is set up again, but
            its information is kept (see section 8).
          </li>
          <li>
            If a charge fails, Razorpay tries again. The account keeps working
            for {GRACE_PERIOD_DAYS} days after the charge was due, then stops
            until a payment goes through.
          </li>
          <li>
            Payments are not refundable, except where the law requires a refund
            or we fail to provide the service you paid for.
          </li>
          <li>
            We may change our prices. AutoPay keeps charging the price you
            approved; a new price applies to you only after you approve it.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="your-data" title="4. The school's information">
        <p>
          The information your school puts into Kora belongs to the school. We
          use it only to provide Kora to you, as our{" "}
          <Link href="/privacy">privacy policy</Link> describes, and never sell
          it or use it for advertising.
        </p>
        <p>The school is responsible for:</p>
        <ul>
          <li>
            having the right to record the information it puts into Kora,
            including permission from parents for their children&apos;s
            information, as Indian law requires;
          </li>
          <li>keeping that information accurate;</li>
          <li>how its own staff use the information they can see in Kora.</li>
        </ul>
      </LegalSection>

      <LegalSection id="whatsapp" title="5. WhatsApp messages">
        <p>
          A school can turn on WhatsApp messages to parents: payment receipts,
          fee reminders and absence alerts. They are sent from Kora&apos;s
          WhatsApp number, named &ldquo;Kora Schools&rdquo;, and begin with the
          school&apos;s name. If you turn them on, you agree to:
        </p>
        <ul>
          <li>
            tell parents beforehand that these messages will come from Kora
            Schools on the school&apos;s behalf;
          </li>
          <li>
            use parents&apos; phone numbers only for messages about their own
            child, and keep them correct;
          </li>
          <li>
            follow WhatsApp&apos;s{" "}
            <a
              href="https://business.whatsapp.com/policy"
              target="_blank"
              rel="noopener noreferrer"
            >
              Business Messaging Policy
            </a>
            .
          </li>
        </ul>
        <p>
          A parent who replies STOP receives no more messages from Kora. We may
          pause a school&apos;s WhatsApp messages if many parents block or
          report them, since that puts the number every school shares at risk.
          WhatsApp delivery depends on Meta, so we cannot promise every message
          arrives.
        </p>
      </LegalSection>

      <LegalSection id="acceptable-use" title="6. Things you must not do">
        <ul>
          <li>
            Use Kora for anything unlawful, or to store information you have no
            right to hold.
          </li>
          <li>Send spam, or messages unrelated to the school, through Kora.</li>
          <li>
            Try to reach another school&apos;s information, or get around limits
            or security.
          </li>
          <li>
            Overload, disrupt, copy or resell Kora, or reverse-engineer it.
          </li>
          <li>Share one school&apos;s account with another school.</li>
        </ul>
      </LegalSection>

      <LegalSection id="availability" title="7. Availability and support">
        <p>
          We work to keep Kora running and your information safe, but we cannot
          promise it will never be interrupted or be free of errors. Planned
          maintenance happens at quiet times where possible. For help, write to
          us at the address below.
        </p>
      </LegalSection>

      <LegalSection id="ending" title="8. Ending the agreement">
        <ul>
          <li>
            You can stop using Kora at any time. To have the school&apos;s
            information deleted, write to us; we delete it within 90 days,
            except billing records we must keep under Indian tax law.
          </li>
          <li>
            We may suspend or close an account that breaks these terms, puts
            other schools or parents at risk, or is not paid for. Except in
            urgent cases, we will warn you first and give you a chance to fix
            the problem.
          </li>
          <li>
            If we ever stop offering Kora, we will give at least 30 days&apos;
            notice so you can take what you need.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="liability" title="9. Responsibility">
        <p>
          Kora is provided &ldquo;as is&rdquo;. The school should check
          important records, such as fee balances and report cards, before
          relying on them.
        </p>
        <p>
          As far as the law allows, we are not liable for indirect or
          consequential losses, such as lost profit or lost opportunities, and
          our total liability for any claim is limited to the amount the school
          paid us in the 12 months before the claim. Nothing here limits
          liability that cannot be limited by law.
        </p>
      </LegalSection>

      <LegalSection id="law" title="10. Law and disputes">
        <p>
          These terms are governed by the laws of India. If a dispute arises,
          write to us first and we will try to settle it together. If we cannot,
          the courts at Jamshedpur, Jharkhand will have jurisdiction.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="11. Changes to these terms">
        <p>
          We may update these terms and will change the date at the top when we
          do. For changes that matter to schools, we will tell school admins by
          email or in the app at least 15 days before they apply. Using Kora
          after that means you accept the new terms.
        </p>
      </LegalSection>

      <LegalSection id="contact" title="12. Contact">
        <LegalContact />
      </LegalSection>
    </LegalPage>
  );
}
