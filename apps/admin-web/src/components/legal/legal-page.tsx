import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { LandingFooter } from "@/components/landing/landing-footer";
import { BUSINESS } from "@/components/landing/landing-content";
import { SiteAnalytics } from "@/components/site-analytics";

/**
 * The privacy policy and terms of service. Meta and Google link to these
 * from their consent screens, so they must open without signing in (see
 * PUBLIC_PATHS in middleware.ts) and must name the business exactly as on
 * its Udyam certificate.
 */
export function LegalPage({
  title,
  updated,
  intro,
  children,
}: {
  title: string;
  /** Shown as "Last updated: …". Change it whenever the text changes. */
  updated: string;
  intro: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="border-b border-violet-100">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2.5"
            aria-label="Kora home"
          >
            <Image
              src="/kora-icon.png"
              alt=""
              width={28}
              height={28}
              className="h-7 w-7 object-contain"
              priority
            />
            <span className="text-lg font-extrabold tracking-tight text-slate-950">
              Kora
            </span>
          </Link>
          <Link
            href="/login"
            className="text-sm font-medium text-slate-600 hover:text-violet-700"
          >
            Log in
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">
          {title}
        </h1>
        <p className="mt-3 text-sm text-slate-500">Last updated: {updated}</p>
        <div className="mt-8 space-y-4 text-base leading-7 text-slate-700">
          {intro}
        </div>
        <div className="mt-4">{children}</div>
      </main>

      <LandingFooter />
      <SiteAnalytics />
    </div>
  );
}

/** A numbered section with its own link, e.g. /privacy#whatsapp. */
export function LegalSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-8 pt-8">
      <h2 className="text-xl font-bold tracking-tight text-slate-950">
        {title}
      </h2>
      <div className="mt-3 space-y-4 text-base leading-7 text-slate-700 [&_a]:font-medium [&_a]:text-violet-700 [&_a:hover]:underline [&_li]:pl-1 [&_strong]:font-semibold [&_strong]:text-slate-900 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6">
        {children}
      </div>
    </section>
  );
}

/** Who to write to, the same block on both pages. */
export function LegalContact() {
  return (
    <address className="not-italic">
      <strong>{BUSINESS.name}</strong>
      <br />
      {BUSINESS.address}
      <br />
      Email: <a href={`mailto:${BUSINESS.email}`}>{BUSINESS.email}</a>
      <br />
      Phone: <a href={BUSINESS.phoneHref}>{BUSINESS.phone}</a>
    </address>
  );
}
