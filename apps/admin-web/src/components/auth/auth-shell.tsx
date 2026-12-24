import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";
import { Kori } from "@schoolos/ui/kori";
import { TRIAL_DURATION_DAYS } from "@/lib/plans";

/** Classes for the text inputs on the sign-in and sign-up pages. */
export const authInputClass =
  "w-full h-10 px-3 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring transition-colors";

/** Classes for the main violet button on the sign-in and sign-up pages. */
export const authButtonClass =
  "w-full h-10 bg-violet-600 hover:bg-violet-700 text-white rounded-lg font-medium text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2";

export function AuthSpinner() {
  return (
    <svg
      className="animate-spin h-4 w-4"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      aria-hidden
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
      />
    </svg>
  );
}

/**
 * Kori's route on the violet panel, in a 600 x 520 box: it leaves Kori's
 * nose, passes each stop and heads off toward the form. Only what Kora does
 * today (landing-content.ts); never school names or customer numbers.
 */
const ROUTE =
  "M196 392 C 214 368, 190 346, 200 320 S 262 248, 290 210 S 380 160, 400 120 C 420 80, 450 40, 530 26 S 700 4, 1000 -30";
const STOPS = [
  { text: "Fee receipts reach parents on WhatsApp", x: 200, y: 320 },
  { text: "Teachers keep working offline", x: 290, y: 210 },
  // Non-breaking space: the number never wraps away from its unit.
  { text: `Free for ${TRIAL_DURATION_DAYS}\u00A0days`, x: 400, y: 120 },
];

/**
 * The layout shared by the sign-in and sign-up pages: Kori's route on a
 * violet panel beside the form (side by side from 1024px, stacked below).
 */
export function AuthShell({
  title,
  subtitle,
  children,
}: Readonly<{ title: string; subtitle: string; children: ReactNode }>) {
  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      <aside className="relative flex flex-col bg-violet-600 text-white px-6 pt-6 pb-8 sm:px-10 lg:w-1/2 lg:min-h-screen lg:overflow-hidden lg:[container-type:inline-size] lg:px-14 lg:pt-12 lg:pb-12 selection:bg-white selection:text-violet-700">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Image
              src="/kora-icon.png"
              alt=""
              width={32}
              height={32}
              className="h-8 w-8 rounded-lg bg-white p-1 object-contain"
              priority
            />
            <span className="text-xl font-bold tracking-tight">Kora</span>
          </div>
          <Kori pose="hello" width={88} className="-my-4 lg:hidden" />
        </div>

        <p className="mt-6 max-w-[16ch] text-[28px] font-semibold leading-[1.1] tracking-[-0.02em] text-balance lg:mt-10 lg:text-[44px] lg:leading-[1.06]">
          Run your school&apos;s day from one place.
        </p>

        {/* The route: a list on small screens, drawn as stops from 1024px. */}
        <div className="relative mt-5 lg:mt-auto lg:aspect-[600/520] lg:w-[min(100%,calc((100dvh_-_300px)*1.154))]">
          <svg
            viewBox="0 0 600 520"
            className="absolute inset-0 hidden h-full w-full overflow-visible lg:block"
            aria-hidden
          >
            {/* The route draws itself from Kori's nose, once (globals.css). */}
            <mask
              id="kora-route-reveal"
              maskUnits="userSpaceOnUse"
              x={0}
              y={-200}
              width={1100}
              height={800}
            >
              <path
                d={ROUTE}
                pathLength={1}
                fill="none"
                stroke="#fff"
                strokeWidth={14}
                className="kora-route-draw"
              />
            </mask>
            <path
              d={ROUTE}
              fill="none"
              stroke="#F59E0B"
              strokeWidth={5}
              strokeLinecap="round"
              strokeDasharray="2 14"
              mask="url(#kora-route-reveal)"
            />
          </svg>
          <Kori
            pose="hello"
            width={230}
            // The glide-in is this page's one moment; Kori then holds still.
            animated={false}
            className="kora-glide-in absolute bottom-0 left-0 hidden h-auto w-[38.33%] -rotate-[14deg] lg:block"
          />
          <ul className="space-y-2.5 lg:space-y-0">
            {STOPS.map((stop) => (
              <li
                key={stop.text}
                // From 1024px a label may run to the panel's padding (100cqw is the
                // panel's content width), and wraps only past it.
                className="flex items-center gap-3 text-[15px] font-medium leading-snug lg:absolute lg:-ml-[11px] lg:w-max lg:max-w-[var(--stop-room)] lg:-translate-y-1/2 lg:text-[18px]"
                style={
                  {
                    left: `${(stop.x / 600) * 100}%`,
                    top: `${(stop.y / 520) * 100}%`,
                    "--stop-room": `calc(100cqw - ${(stop.x / 600) * 100}%)`,
                  } as CSSProperties
                }
              >
                <span
                  className="size-[22px] shrink-0 rounded-full border-[6px] border-amber-500 bg-white"
                  aria-hidden
                />
                {stop.text}
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="flex flex-1 items-start justify-center px-6 py-10 sm:px-10 lg:items-center lg:p-12">
        <div className="w-full max-w-sm">
          <div className="mb-8">
            <h1 className="mb-1 text-2xl font-bold tracking-tight">{title}</h1>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </div>

          {children}
        </div>
      </main>
    </div>
  );
}
