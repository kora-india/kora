import Image from "next/image";
import type { ReactNode } from "react";

const SHOWCASE_SCHOOLS = [
  { label: "Delhi Public School", users: "1,284 students", status: "Pro" },
  { label: "Greenfield Academy", users: "856 students", status: "Basic" },
];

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
 * The two-panel layout shared by the sign-in and sign-up pages: the violet
 * brand panel on the left (large screens only), the form on the right.
 */
export function AuthShell({
  title,
  subtitle,
  children,
}: Readonly<{ title: string; subtitle: string; children: ReactNode }>) {
  return (
    <div className="min-h-screen flex">
      {/* Left panel */}
      <div className="hidden lg:flex lg:w-1/2 bg-gradient-to-br from-violet-600 via-violet-700 to-indigo-800 p-12 flex-col justify-between relative overflow-hidden">
        <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHZpZXdCb3g9IjAgMCA2MCA2MCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZyBmaWxsPSJub25lIiBmaWxsLXJ1bGU9ImV2ZW5vZGQiPjxnIGZpbGw9IiNmZmYiIGZpbGwtb3BhY2l0eT0iMC4wNCI+PHBhdGggZD0ibTM2IDM0djZoNnYtNnptLTEyIDB2Nmg2di02em0wLTEydjZoNnYtNnoiLz48L2c+PC9nPjwvc3ZnPg==')] opacity-40" />
        <div className="relative">
          <div className="flex items-center gap-3 mb-12">
            <div className="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center backdrop-blur-sm p-1 border border-white/20">
              <Image
                src="/kora-icon.png"
                alt="Kora"
                width={32}
                height={32}
                className="w-8 h-8 object-contain"
                priority
              />
            </div>
            <span className="text-white font-bold text-xl tracking-tight">
              Kora
            </span>
          </div>
          <h1 className="text-4xl font-bold text-white leading-tight mb-4">
            Modern School
            <br />
            Management Platform
          </h1>
          <p className="text-violet-200 text-lg leading-relaxed">
            Everything your school needs in one elegant, powerful platform.
          </p>
        </div>
        <div className="relative space-y-4">
          {SHOWCASE_SCHOOLS.map((school) => (
            <div
              key={school.label}
              className="bg-white/10 backdrop-blur-sm rounded-xl p-4 flex items-center justify-between border border-white/10"
            >
              <div>
                <p className="text-white text-sm font-medium">{school.label}</p>
                <p className="text-violet-200 text-xs">{school.users}</p>
              </div>
              <span className="text-xs bg-white/20 text-white px-2 py-1 rounded-full">
                {school.status}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Right panel */}
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex items-center gap-2 mb-8">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center p-0.5">
              <Image
                src="/kora-icon.png"
                alt="Kora"
                width={28}
                height={28}
                className="w-7 h-7 object-contain"
              />
            </div>
            <span className="font-bold text-lg">Kora</span>
          </div>

          <div className="mb-8">
            <h2 className="text-2xl font-bold mb-1">{title}</h2>
            <p className="text-muted-foreground text-sm">{subtitle}</p>
          </div>

          {children}
        </div>
      </div>
    </div>
  );
}
