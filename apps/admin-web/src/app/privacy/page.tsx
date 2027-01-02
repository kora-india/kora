import type { Metadata } from "next";
import Link from "next/link";
import {
  LegalContact,
  LegalPage,
  LegalSection,
} from "@/components/legal/legal-page";
import { BUSINESS } from "@/components/landing/landing-content";
import { SHARE_OPEN_GRAPH } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: `How ${BUSINESS.name} collects, uses and protects the information schools keep in Kora, including WhatsApp messages to parents.`,
  alternates: { canonical: "/privacy" },
  openGraph: {
    ...SHARE_OPEN_GRAPH,
    title: "Kora privacy policy",
    url: "/privacy",
  },
};

/*
 * Keep every statement true to what the app does today. When a feature
 * changes what is collected or who receives it (a new service, a new kind of
 * message), update the matching section and the date.
 */
export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      updated="2 January 2027"
      intro={
        <>
          <p>
            Kora is school management software made by {BUSINESS.name}, a
            business registered in India (Udyam registration
            UDYAM-JH-22-0031688). This policy explains what information Kora
            holds, why, who else handles it, and what you can ask us to do with
            it. It applies to the website www.koraschools.in, the Kora web app,
            the teacher app, the desktop app, and the WhatsApp messages Kora
            sends.
          </p>
          <p>
            We follow India&apos;s Digital Personal Data Protection Act, 2023
            and the Information Technology Act, 2000.
          </p>
        </>
      }
    >
      <LegalSection id="roles" title="1. Schools decide, Kora carries out">
        <p>
          A school that uses Kora decides what it records about its students,
          parents and staff, and why. For that information the school is
          responsible (the &ldquo;data fiduciary&rdquo;), and Kora handles it
          only on the school&apos;s instructions, to run the service for that
          school.
        </p>
        <p>
          For the accounts of the people who sign in to Kora, and for a
          school&apos;s billing with us, Kora itself is responsible.
        </p>
        <p>
          If you are a parent, student or staff member, the quickest way to see
          or correct your information is to ask your school. We will help the
          school with any request.
        </p>
      </LegalSection>

      <LegalSection id="what-we-collect" title="2. What information Kora holds">
        <p>
          <strong>People who sign in</strong> (school admins, accountants,
          teachers and staff): name, email address, phone number, role and
          permissions, and a password, which is stored only as a one-way hash.
          If you sign in with Google, we receive your name, email address and
          profile picture from Google. We never receive your Google password.
        </p>
        <p>
          <strong>Students and parents</strong>, as entered by the school:
        </p>
        <ul>
          <li>
            name, date of birth, gender, admission and roll number, class and
            section, photo, blood group, address, PAN and APAAR ID if the school
            records them, and any extra fields the school adds;
          </li>
          <li>parent or guardian name, phone number and email address;</li>
          <li>
            attendance, exam marks, homework and notices, transport route and
            stop, fee charges, payments, receipts and balances.
          </li>
        </ul>
        <p>
          <strong>Staff</strong>, as entered by the school: contact details,
          qualification, joining date, salary, salary slips, PAN, UAN, Aadhaar
          number and bank account details, UPI ID, and documents the school
          uploads. Aadhaar and bank account numbers are stored encrypted, and
          Kora shows only their last four digits.
        </p>
        <p>
          <strong>School billing</strong>: the plan, billing period, whether
          AutoPay is on, and the subscription and payment references from
          Razorpay. Card numbers, UPI IDs and PINs, and bank details go to
          Razorpay directly; Kora never sees or stores them.
        </p>
        <p>
          <strong>Technical information</strong>: the devices and browsers you
          are signed in on and when they were last used (so you can see them and
          sign them out); a log of important actions in the school&apos;s
          account, such as who recorded a payment or changed a setting, with the
          IP address and browser each came from; and error reports when
          something breaks.
        </p>
        <p>
          <strong>Visitors to our public pages</strong> (the home page, the demo
          form, sign-up, this policy and the terms): which page was opened, the
          website or link it was opened from, the approximate location, and the
          type of device and browser. This is used only to count visits. It uses
          no cookies, is not linked to your name or account, and is not
          collected on the pages you see after signing in.
        </p>
        <p>
          <strong>People who contact us</strong> through the demo form,
          WhatsApp, phone or email: your name, number or email address, and what
          you tell us, such as your school&apos;s name, town and number of
          students, so we can reply.
        </p>
      </LegalSection>

      <LegalSection id="how-we-use" title="3. How we use it">
        <ul>
          <li>
            To provide Kora to the school: everything the school asks the app to
            do.
          </li>
          <li>
            To send messages the service needs: sign-up codes, password resets,
            login details for new staff accounts, salary slips by email, and the
            WhatsApp messages described below.
          </li>
          <li>To keep accounts secure, prevent misuse, and fix problems.</li>
          <li>To bill the school for its plan and to answer its questions.</li>
        </ul>
        <p>
          We do not sell personal information. We do not use it for advertising,
          and we do not show ads in Kora. We do not use students&apos;,
          parents&apos; or staff members&apos; information to market anything to
          them.
        </p>
      </LegalSection>

      <LegalSection id="whatsapp" title="4. WhatsApp messages to parents">
        <p>
          A school can choose to send parents WhatsApp messages through Kora:
          payment receipts, reminders before a fee is due, reminders when a fee
          is overdue, and alerts when a student is marked absent. Each kind is
          off until the school turns it on.
        </p>
        <p>
          The messages are sent from Kora&apos;s WhatsApp business number, named
          &ldquo;Kora Schools&rdquo;, and each one begins with the school&apos;s
          name. To send them, Kora gives Meta Platforms (which runs WhatsApp)
          the parent&apos;s phone number and the message text, which includes
          the school&apos;s name, the student&apos;s name, and details such as
          an amount, a date or a receipt number. Meta handles this under the{" "}
          <a
            href="https://www.whatsapp.com/legal/business-terms"
            target="_blank"
            rel="noopener noreferrer"
          >
            WhatsApp Business terms
          </a>
          . Kora keeps a record of each message and whether it was delivered, so
          the school can see it.
        </p>
        <p>
          <strong>To stop these messages</strong>, reply <strong>STOP</strong>{" "}
          to any of them. Kora then sends no more WhatsApp messages to that
          number, from any school. Reply <strong>START</strong> to receive them
          again. You can also ask your school, or write to us.
        </p>
        <p>
          The school is responsible for telling parents before it turns these
          messages on.
        </p>
      </LegalSection>

      <LegalSection
        id="service-providers"
        title="5. Who else handles the information"
      >
        <p>
          Kora uses these companies to run the service. Each one receives only
          what it needs for its job:
        </p>
        <ul>
          <li>
            <strong>Vercel</strong>: hosts the website and the app, and counts
            visits to our public pages.
          </li>
          <li>
            <strong>Supabase</strong>: stores the database.
          </li>
          <li>
            <strong>Upstash</strong>: keeps track of signed-in devices and
            limits repeated attempts.
          </li>
          <li>
            <strong>Cloudinary</strong>: stores photos and uploaded documents.
          </li>
          <li>
            <strong>Razorpay</strong>: holds schools&apos; AutoPay mandates and
            takes their payments for Kora plans.
          </li>
          <li>
            <strong>Meta (WhatsApp)</strong>: delivers WhatsApp messages to
            parents, and carries the chat if you message us on WhatsApp.
          </li>
          <li>
            <strong>Google</strong>: &ldquo;Sign in with Google&rdquo;, for
            people who choose it.
          </li>
          <li>
            <strong>Resend</strong>: delivers the emails listed above, and the
            one that tells us when someone sends the demo form.
          </li>
          <li>
            <strong>Sentry</strong>: receives error reports so we can fix
            problems.
          </li>
        </ul>
        <p>
          Some of these companies store or process information on servers
          outside India. We share information with anyone else only if the law
          requires it, for example a valid order from a court or government
          authority.
        </p>
      </LegalSection>

      <LegalSection id="cookies" title="6. Cookies">
        <p>
          Kora uses one essential cookie to keep you signed in, and your
          browser&apos;s storage to remember small choices, such as whether you
          have seen the welcome tour. We do not use advertising or tracking
          cookies; visits to our public pages are counted without them.
        </p>
      </LegalSection>

      <LegalSection id="security" title="7. How we protect it">
        <ul>
          <li>All traffic to Kora is encrypted (HTTPS).</li>
          <li>Passwords are stored only as one-way hashes.</li>
          <li>
            Aadhaar and bank account numbers are encrypted in the database.
          </li>
          <li>
            Each school&apos;s information is kept separate, and people see only
            what their role in their own school allows.
          </li>
          <li>
            You can see every device signed in to your account and sign any of
            them out. A school admin can sign a person out everywhere.
          </li>
        </ul>
        <p>
          No system is perfectly secure. If a breach affects your information,
          we will tell the affected school, and the people and authorities the
          law requires us to tell, without undue delay.
        </p>
      </LegalSection>

      <LegalSection id="retention" title="8. How long we keep it">
        <p>
          We keep a school&apos;s information for as long as its account is
          open. If a trial or plan ends, the information is kept so the school
          can pick up where it left off when it renews.
        </p>
        <p>
          When a school asks us to close its account, we delete its information
          within 90 days, except billing records we must keep under Indian tax
          law. Copies in backups are removed as the backups expire.
        </p>
        <p>
          If you contact us before signing up, we keep your details for as long
          as we need them to reply and help you get started, and delete them
          sooner if you ask.
        </p>
        <p>
          Records of WhatsApp opt-outs (STOP replies) are kept so we keep
          honouring them.
        </p>
      </LegalSection>

      <LegalSection id="your-rights" title="9. Your rights">
        <p>
          Under the Digital Personal Data Protection Act, 2023, you can ask:
        </p>
        <ul>
          <li>
            what information is held about you, and who it has been shared with;
          </li>
          <li>for incorrect or incomplete information to be corrected;</li>
          <li>for information to be erased when it is no longer needed;</li>
          <li>
            to nominate someone to act for you if you die or become unable to;
          </li>
          <li>
            to have a complaint about how your information is handled answered.
          </li>
        </ul>
        <p>
          Parents, students and staff should usually ask their school first,
          since the school decides what it records. You can also write to us at
          the address below and we will work with the school.
        </p>
      </LegalSection>

      <LegalSection id="children" title="10. Children">
        <p>
          Kora holds information about school students, many of whom are under
          18. Students do not sign in to Kora; their information is entered by
          their school, which is responsible for having their parents&apos;
          permission. Kora uses it only to run the service for that school, and
          never to track students or show them advertising.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="11. Changes to this policy">
        <p>
          If we change this policy, we will update the date at the top. If a
          change affects how schools&apos; information is used, we will tell
          school admins in advance by email or in the app.
        </p>
      </LegalSection>

      <LegalSection id="contact" title="12. Contact and grievances">
        <p>
          For questions, requests or complaints about privacy, write to our
          grievance officer. We reply within 7 days and aim to resolve
          complaints within 30 days.
        </p>
        <LegalContact />
        <p>
          If you are not satisfied with our answer, you can complain to the Data
          Protection Board of India.
        </p>
        <p>
          See also our <Link href="/terms">terms of service</Link>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
