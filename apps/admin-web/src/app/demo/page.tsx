import type { Metadata } from "next";
import { DemoForm } from "@/components/demo/demo-form";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingNav } from "@/components/landing/landing-nav";
import { BUSINESS } from "@/components/landing/landing-content";
import { SiteAnalytics } from "@/components/site-analytics";
import { SHARE_OPEN_GRAPH } from "@/lib/site";

export const metadata: Metadata = {
  title: "Book a demo",
  description:
    "See Kora with someone who can answer your questions. Tell us about your school and we'll call you to fix a time.",
  alternates: { canonical: "/demo" },
  openGraph: {
    ...SHARE_OPEN_GRAPH,
    title: "Book a demo of Kora",
    url: "/demo",
  },
};

/** The form goes to the super admin's Enquiries page. */
export default function DemoPage() {
  return (
    <div className="min-h-screen overflow-x-hidden bg-white font-sans text-slate-900 antialiased selection:bg-violet-200 selection:text-violet-950">
      <LandingNav />
      <main className="bg-[linear-gradient(180deg,#f3efff_0%,#f8f6ff_60%,#ffffff_100%)] pb-20 pt-28 sm:pb-28 lg:pt-36">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-start gap-10 px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-16 lg:px-8">
          <div className="max-w-xl lg:pt-6">
            <h1 className="text-balance text-4xl font-extrabold leading-[1.08] tracking-[-0.03em] text-slate-950 sm:text-5xl">
              Book a demo, or just ask a question
            </h1>
            <p className="mt-5 text-lg leading-relaxed text-slate-600">
              Tell us a little about your school. We&apos;ll call you to fix a
              time, show you how Kora works and answer your questions.
            </p>
            <p className="mt-5 text-lg leading-relaxed text-slate-600">
              Prefer to talk now? Call{" "}
              <a
                href={BUSINESS.phoneHref}
                className="whitespace-nowrap font-semibold text-violet-700 underline-offset-4 hover:underline"
              >
                {BUSINESS.phone}
              </a>
              .
            </p>
          </div>
          <div className="relative rounded-3xl border border-violet-100 bg-white p-5 shadow-[0_32px_64px_-36px_rgba(76,29,149,0.4)] sm:p-8">
            <DemoForm />
          </div>
        </div>
      </main>
      <LandingFooter />
      <SiteAnalytics />
    </div>
  );
}
