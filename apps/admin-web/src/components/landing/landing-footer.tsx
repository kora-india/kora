import Image from "next/image";
import Link from "next/link";
import { BUSINESS, NAV_LINKS, WHATSAPP_CHAT_LINK } from "./landing-content";

export function LandingFooter() {
  return (
    <footer className="border-t border-violet-100 bg-[#faf9ff]">
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 py-14 sm:px-6 md:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))] lg:px-8">
        <div className="max-w-sm">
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
            />
            <span className="text-lg font-extrabold tracking-tight text-slate-950">
              Kora
            </span>
          </Link>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            School management for students, staff, fees, attendance, exams and
            transport, in one simple place.
          </p>
        </div>
        <nav aria-label="Product">
          <p className="text-sm font-semibold text-slate-900">Product</p>
          <ul className="mt-4 space-y-3 text-sm text-slate-600">
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href} className="hover:text-violet-700">
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Account">
          <p className="text-sm font-semibold text-slate-900">Get started</p>
          <ul className="mt-4 space-y-3 text-sm text-slate-600">
            <li>
              <Link href="/register" className="hover:text-violet-700">
                Start free trial
              </Link>
            </li>
            <li>
              <Link href="/login" className="hover:text-violet-700">
                Log in
              </Link>
            </li>
            <li>
              <Link href="/forgot-password" className="hover:text-violet-700">
                Reset your password
              </Link>
            </li>
          </ul>
        </nav>
        <nav aria-label="Contact">
          <p className="text-sm font-semibold text-slate-900">Talk to us</p>
          <ul className="mt-4 space-y-3 text-sm text-slate-600">
            <li>
              <Link href="/demo" className="hover:text-violet-700">
                Book a demo
              </Link>
            </li>
            <li>
              <a
                href={WHATSAPP_CHAT_LINK}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-violet-700"
              >
                Chat on WhatsApp
              </a>
            </li>
            <li>
              <a href={BUSINESS.phoneHref} className="hover:text-violet-700">
                Call {BUSINESS.phone}
              </a>
            </li>
            <li>
              <a
                href={`mailto:${BUSINESS.email}`}
                className="break-words hover:text-violet-700"
              >
                {BUSINESS.email}
              </a>
            </li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-violet-100">
        <div className="mx-auto max-w-7xl space-y-1.5 px-4 py-6 text-xs text-slate-500 sm:px-6 lg:px-8">
          <address className="not-italic leading-relaxed">
            {BUSINESS.name} · {BUSINESS.address} ·{" "}
            <a href={BUSINESS.phoneHref} className="hover:text-violet-700">
              {BUSINESS.phone}
            </a>
          </address>
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <span>
              © {new Date().getFullYear()} {BUSINESS.name}. All rights reserved.
            </span>
            <Link href="/privacy" className="hover:text-violet-700">
              Privacy policy
            </Link>
            <Link href="/terms" className="hover:text-violet-700">
              Terms of service
            </Link>
          </p>
        </div>
      </div>
    </footer>
  );
}
