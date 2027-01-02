import { existsSync } from "fs";
import path from "path";
import { LandingNav } from "@/components/landing/landing-nav";
import { HeroSection } from "@/components/landing/hero-section";
import { ModuleStrip } from "@/components/landing/module-strip";
import { WhatsAppSection } from "@/components/landing/whatsapp-section";
import { FeatureShowcase } from "@/components/landing/feature-showcase";
import { FactsBand } from "@/components/landing/facts-band";
import { HowItWorks } from "@/components/landing/how-it-works";
import { PricingSection } from "@/components/landing/pricing-section";
import { FaqSection } from "@/components/landing/faq-section";
import { CtaBand } from "@/components/landing/cta-band";
import { LandingFooter } from "@/components/landing/landing-footer";
import { WhatsAppChatButton } from "@/components/landing/whatsapp-chat-button";
import { SiteAnalytics } from "@/components/site-analytics";
import { getPlanCatalog } from "@/lib/plan-catalog";
import { BUSINESS } from "@/components/landing/landing-content";
import { SHARE_OPEN_GRAPH, SITE, SITE_URL } from "@/lib/site";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { absolute: SITE.title },
  alternates: { canonical: "/" },
  openGraph: { ...SHARE_OPEN_GRAPH, url: "/" },
};

/**
 * Who runs the site, for Google: the business behind Kora (name and address
 * as on its Udyam certificate) and the product itself. Lets a search for
 * "Kora School Software" show the right name, logo and address.
 */
const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE.name,
      legalName: BUSINESS.name,
      url: SITE_URL,
      logo: `${SITE_URL}/kora-icon.png`,
      telephone: BUSINESS.phone,
      address: {
        "@type": "PostalAddress",
        streetAddress: BUSINESS.street,
        addressLocality: BUSINESS.city,
        addressRegion: BUSINESS.state,
        postalCode: BUSINESS.pin,
        addressCountry: "IN",
      },
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE.name,
      url: SITE_URL,
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      name: SITE.name,
      url: SITE_URL,
      description: SITE.description,
      applicationCategory: "BusinessApplication",
      applicationSubCategory: "School management software",
      operatingSystem: "Web, Windows, macOS, Android, iOS",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
  ],
};

// Plans come from the database: rebuilt when the super admin saves a plan
// (see updatePlan), and at least every five minutes.
export const revalidate = 300;

// The feature section's photo: drop a transparent cut-out at one of these
// paths in /public and it's used on the next build.
const PHOTO_PATHS = [
  "/landing/student.png",
  "/landing/student.webp",
  "/landing/student.jpg",
];

function featurePhoto() {
  return (
    PHOTO_PATHS.find((p) =>
      existsSync(path.join(process.cwd(), "public", p)),
    ) ?? null
  );
}

export default async function Home() {
  const plans = await getPlanCatalog();
  return (
    <div className="min-h-screen overflow-x-hidden bg-white font-sans text-slate-900 antialiased selection:bg-violet-200 selection:text-violet-950">
      <script
        type="application/ld+json"
        // Built from constants above, not user input.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <LandingNav />
      <main>
        <HeroSection />
        <ModuleStrip />
        <WhatsAppSection />
        <FeatureShowcase photoSrc={featurePhoto()} />
        <FactsBand plans={plans} />
        <HowItWorks />
        <PricingSection plans={plans} />
        <FaqSection plans={plans} />
        <CtaBand plans={plans} />
      </main>
      <LandingFooter />
      <WhatsAppChatButton />
      <SiteAnalytics />
    </div>
  );
}
