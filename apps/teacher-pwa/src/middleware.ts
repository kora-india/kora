import { auth } from "@schoolos/auth";
import { NextResponse } from "next/server";

export default auth((req) => {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/api/auth") || pathname.startsWith("/login"))
    return NextResponse.next();
  const isApi = pathname.startsWith("/api/");
  // API calls get a status, not a redirect: fetch follows a redirect to the
  // login page and sees "200 OK", so an offline save would look sent.
  if (!req.auth?.user) {
    if (isApi)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.redirect(new URL("/login", req.url));
  }

  const role = req.auth.user.role;
  if (role !== "TEACHER" && role !== "SUPER_ADMIN") {
    if (isApi)
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.redirect(
      new URL("/login?error=ForbiddenRole", req.url),
    );
  }

  // A temporary password is replaced before anything else.
  if (req.auth.user.mustChangePassword && role !== "SUPER_ADMIN") {
    if (pathname === "/change-password" || pathname === "/api/account/password")
      return NextResponse.next();
    if (isApi) {
      return NextResponse.json(
        { error: "Change your temporary password first" },
        { status: 403 },
      );
    }
    return NextResponse.redirect(new URL("/change-password", req.url));
  }

  return NextResponse.next();
});

export const config = {
  // sw.js and manifest.json must load before sign-in (U8), and so must
  // pictures: the service worker saves Kori for offline use at install.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw\\.js|manifest\\.json|.*\\.(?:png|svg)$).*)",
  ],
  // Next.js 15.2+ supports Node.js middleware runtime (experimental).
  runtime: "nodejs",
};
