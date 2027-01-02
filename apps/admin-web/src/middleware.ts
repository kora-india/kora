import { auth, sessionStillOn } from "@schoolos/auth";
import { NextResponse } from "next/server";

const PUBLIC_PATHS = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/suspended",
  "/expired",
  "/api/health",
  "/api/auth",
  "/api/cron",
  // Meta's delivery updates; checked by signature, not by login.
  "/api/whatsapp/webhook",
  // Razorpay's AutoPay events; checked by signature, not by login.
  "/api/payment/webhook",
  // The website's "Book a demo" form.
  "/demo",
  // Linked from Google's and Meta's consent screens, and from sign-up.
  "/privacy",
  "/terms",
  // Read by search engines and link previews, which never sign in.
  "/robots.txt",
  "/sitemap.xml",
  "/opengraph-image",
  "/twitter-image",
];

function isPublic(pathname: string) {
  if (pathname === "/") return true;
  return PUBLIC_PATHS.some((p) => pathname.startsWith(p));
}

export default auth(async (req) => {
  const { pathname } = req.nextUrl;

  // Redirect Vercel deployment-specific URLs to the canonical domain.
  // Session cookies are bound to NEXTAUTH_URL's domain, so auth cannot
  // work on the deployment URL (*.vercel.app deployment hash URLs).
  const canonicalOrigin = process.env.NEXTAUTH_URL || process.env.AUTH_URL;
  if (canonicalOrigin) {
    const canonical = new URL(canonicalOrigin);
    if (req.nextUrl.hostname !== canonical.hostname) {
      const target = new URL(
        req.nextUrl.pathname + req.nextUrl.search,
        canonical.origin,
      );
      return NextResponse.redirect(target, { status: 301 });
    }
  }

  // Always allow public paths
  if (isPublic(pathname)) {
    // Redirect authenticated users away from login, register, and landing page
    if (
      // A session with no user (ended, deactivated) is signed out; treating
      // it as signed in here bounced it between /login and /dashboard.
      req.auth?.user &&
      (pathname.startsWith("/login") ||
        pathname.startsWith("/register") ||
        pathname === "/") &&
      // Asked afresh: a device signed out a moment ago can still look signed
      // in to this check while the dashboard already sends it here.
      (await sessionStillOn(req))
    ) {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }
    return NextResponse.next();
  }

  // Require auth for everything else
  if (!req.auth?.user) {
    const loginUrl = new URL("/login", req.url);
    return NextResponse.redirect(loginUrl);
  }

  const user = req.auth.user;

  // A login made with a temporary password (teachers, accountants, schools
  // the super admin creates) chooses its own before anything else. The super
  // admin's password comes from the environment, so it's never asked.
  if (user?.mustChangePassword && user.role !== "SUPER_ADMIN") {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Change your temporary password first" },
        { status: 403 },
      );
    }
    if (pathname !== "/change-password") {
      return NextResponse.redirect(new URL("/change-password", req.url));
    }
    return NextResponse.next();
  }

  // SUPER_ADMIN has no schoolId, so school-scoped pages have nothing to show them.
  // Redirect stray direct navigation to the page built for their role.
  const SUPER_ADMIN_ALLOWED = [
    "/dashboard",
    "/schools",
    "/enquiries",
    "/subscriptions",
    "/analytics",
    "/settings",
  ];
  if (
    user?.role === "SUPER_ADMIN" &&
    !SUPER_ADMIN_ALLOWED.some(
      (p) => pathname === p || pathname.startsWith(p + "/"),
    )
  ) {
    return NextResponse.redirect(new URL("/schools", req.url));
  }

  // Security headers are set for every route in next.config.js.
  return NextResponse.next();
});

export const config = {
  // Exclude Next.js internals and common static assets; otherwise CSS/JS can get redirected.
  // _vercel is Vercel's own visit counter (components/site-analytics); sent to
  // /login, it would record nothing.
  matcher: [
    "/((?!_next/static|_next/image|_vercel/|favicon.ico|.*\\.(?:png|svg|ico)$).*)",
  ],
  // Next.js 15.2+ supports Node.js middleware runtime (experimental).
  // This avoids Edge runtime limitations when importing Node-only deps.
  runtime: "nodejs",
};
