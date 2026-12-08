import NextAuth from "next-auth";
import { getToken } from "next-auth/jwt";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import bcrypt from "bcryptjs";
import { UserRole } from "@schoolos/types";
import type { SessionUser } from "@schoolos/types";
import type { NextAuthConfig } from "next-auth";
import { recordAuthEvent } from "./events";
import { handleGoogleSignIn } from "./google";
import {
  checkSession,
  createSession,
  endSession,
  sessionKeyOf,
} from "./sessions";

/** Google sign-in is on when the server has its OAuth keys. */
export const googleSignInEnabled = Boolean(
  process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET,
);

/**
 * Set by the sign-up page before it sends someone to Google: only then may a
 * new email become an account. Cookies are per site, so the teacher app
 * never creates accounts.
 */
export const GOOGLE_SIGNUP_COOKIE = "kora_google_signup";

/** Where the person stands, for the activity log. */
async function requestInfo() {
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    return {
      ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
      userAgent: h.get("user-agent"),
    };
  } catch {
    return { ip: null, userAgent: null };
  }
}

async function takeSignUpCookie() {
  try {
    const { cookies } = await import("next/headers");
    const jar = await cookies();
    const wanted = jar.get(GOOGLE_SIGNUP_COOKIE)?.value === "1";
    if (wanted) jar.delete(GOOGLE_SIGNUP_COOKIE);
    return wanted;
  } catch {
    return false;
  }
}

declare module "next-auth" {
  interface Session {
    user: SessionUser;
    /** Names this device in "Where you're signed in" (never the session id). */
    sessionKey?: string;
  }

  interface User extends SessionUser {}
}

/** How often a signed-in token re-reads the user and school from the database. */
export const DB_RECHECK_TRACKED_MS = 30 * 60 * 1000;
export const DB_RECHECK_UNTRACKED_MS = 2 * 60 * 1000;

const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number,
): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxAttempts) {
    return false;
  }
  entry.count += 1;
  return true;
}

export const authConfig: NextAuthConfig = {
  secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET,
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        if (!credentials?.email || !credentials?.password) return null;

        const email = (credentials.email as string).trim().toLowerCase();
        const password = credentials.password as string;

        // Minimum password length of 8 characters
        if (password.length < 8) return null;

        const ip =
          (request as any)?.headers
            ?.get?.("x-forwarded-for")
            ?.split(",")[0]
            ?.trim() || "127.0.0.1";

        const ipAllowed = checkRateLimit(
          `auth:login:ip:${ip}`,
          15,
          15 * 60 * 1000,
        );
        const emailAllowed = checkRateLimit(
          `auth:login:email:${email}`,
          5,
          15 * 60 * 1000,
        );

        if (!ipAllowed || !emailAllowed) {
          throw new Error(
            "Too many login attempts. Please try again in 15 minutes.",
          );
        }

        const { prisma } = await import("@schoolos/db");
        const user = await prisma.user.findUnique({
          where: { email },
          include: { school: true },
        });

        if (!user) return null;

        const requestInfo = {
          ip: ip === "127.0.0.1" ? null : ip,
          userAgent: (request as any)?.headers?.get?.("user-agent") ?? null,
        };
        const isValid = await bcrypt.compare(password, user.password);

        if (!isValid) {
          await recordAuthEvent(
            user,
            "auth.login_failed",
            "Failed sign-in: wrong password",
            requestInfo,
          );
          return null;
        }
        if (!user.isActive || (user.school && !user.school.isActive)) {
          await recordAuthEvent(
            user,
            "auth.login_blocked",
            user.isActive
              ? "Sign-in blocked: the school account is suspended"
              : "Sign-in blocked: this login is deactivated",
            requestInfo,
          );
          return null;
        }

        loginAttempts.delete(`auth:login:email:${email}`);
        await recordAuthEvent(user, "auth.login", "Signed in", requestInfo);

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          // Prisma's generated UserRole enum and @schoolos/types's UserRole
          // are structurally identical but nominally distinct types.
          role: user.role as unknown as UserRole,
          schoolId: user.schoolId,
          image: user.image,
          mustChangePassword: user.mustChangePassword,
        };
      },
    }),
    ...(googleSignInEnabled
      ? [
          Google({
            clientId: process.env.AUTH_GOOGLE_ID,
            clientSecret: process.env.AUTH_GOOGLE_SECRET,
            // Let people with several Google accounts pick the school one.
            authorization: { params: { prompt: "select_account" } },
          }),
        ]
      : []),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider !== "google") return true;
      const result = await handleGoogleSignIn(profile as any, {
        allowSignUp: await takeSignUpCookie(),
        request: await requestInfo(),
      });
      if (!result.ok) return `/login?error=${result.problem}`;
      // From here on the session is the Kora account's, not Google's.
      Object.assign(user, result.user);
      return true;
    },
    async jwt({ token, user, account, trigger }) {
      if (user && account?.provider === "google") {
        // The Kora account the signIn callback found or made for this email.
        const { prisma } = await import("@schoolos/db");
        const dbUser = await prisma.user.findUnique({
          where: { email: String(user.email ?? "").toLowerCase() },
          select: {
            id: true,
            name: true,
            role: true,
            schoolId: true,
            mustChangePassword: true,
          },
        });
        if (!dbUser) {
          token.invalid = true;
          delete token.id;
          return token;
        }
        Object.assign(user, dbUser);
        token.name = dbUser.name;
      }
      if (user) {
        token.id = user.id as string;
        token.role = user.role;
        token.schoolId = user.schoolId;
        token.mustChangePassword = (user as any).mustChangePassword;
        token.lastChecked = Date.now();
        token.issuedAt = Date.now();
        // The session's record in Redis: signing out or revoking it there
        // ends this token too (sessions.ts).
        const sid = await createSession(
          {
            id: user.id as string,
            schoolId: (user.schoolId as string | null) ?? null,
            role: String(user.role),
          },
          {
            method: account?.provider === "google" ? "google" : "password",
            userAgent: (await requestInfo()).userAgent,
          },
        );
        if (sid) token.sid = sid;
        else delete token.sid;
      }

      if (!token.id) return token;

      // A tracked session that was signed out or revoked ends here.
      const tracked = token.sid
        ? await checkSession(token.sid as string)
        : "unknown";
      if (tracked === "ended") {
        token.invalid = true;
        delete token.id;
        return token;
      }

      // Everything in the app that should sign someone out (deactivating,
      // suspending a school, a new password) ends their sessions in Redis, so
      // a session Redis vouches for only needs the database now and then, for
      // changes made outside the app: scripts, edits by hand. When Redis
      // can't answer, or the token is from before tracking, the database is
      // asked every couple of minutes instead.
      const now = Date.now();
      const lastChecked = (token.lastChecked as number) || 0;
      const recheckAfter =
        tracked === "valid" ? DB_RECHECK_TRACKED_MS : DB_RECHECK_UNTRACKED_MS;
      if (trigger === "update" || now - lastChecked > recheckAfter) {
        try {
          const { prisma } = await import("@schoolos/db");
          const dbUser = await prisma.user.findUnique({
            where: { id: token.id as string },
            select: {
              isActive: true,
              role: true,
              schoolId: true,
              passwordChangedAt: true,
              mustChangePassword: true,
              school: { select: { isActive: true } },
            },
          });

          if (!dbUser || !dbUser.isActive) {
            token.invalid = true;
            delete token.id;
            return token;
          }

          if (dbUser.school && !dbUser.school.isActive) {
            token.invalid = true;
            delete token.id;
            return token;
          }

          if (
            dbUser.passwordChangedAt &&
            token.issuedAt &&
            dbUser.passwordChangedAt.getTime() > (token.issuedAt as number)
          ) {
            token.invalid = true;
            delete token.id;
            return token;
          }

          token.role = dbUser.role;
          token.schoolId = dbUser.schoolId;
          token.mustChangePassword = dbUser.mustChangePassword;
          token.lastChecked = now;
        } catch {
          // Allow cached token if DB is temporarily unreachable
        }
      }

      return token;
    },
    async session({ session, token }) {
      if (token.invalid || !token.id) {
        return {
          ...session,
          user: null as any,
        };
      }
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as UserRole;
        session.user.schoolId = token.schoolId as string | null;
        session.user.mustChangePassword = token.mustChangePassword as boolean;
      }
      if (token.sid) session.sessionKey = sessionKeyOf(token.sid as string);
      return session;
    },
  },
  events: {
    async signOut(message) {
      const token = "token" in message ? message.token : null;
      // Ends the session in Redis, so a copy of the cookie stops working too.
      await endSession(token?.sid as string | undefined);
      if (!token?.id) return;
      await recordAuthEvent(
        {
          id: token.id as string,
          name: token.name,
          role: token.role as string,
          schoolId: (token.schoolId as string | null) ?? null,
        },
        "auth.logout",
        "Signed out",
      );
    },
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  session: {
    strategy: "jwt",
    maxAge: 7 * 24 * 60 * 60, // 7 days (reduced from default 30 days)
  },
  trustHost: true,
};

export const { handlers, auth, signIn, signOut } = NextAuth(authConfig);

/**
 * Whether a request's session is still on, asking Redis afresh. For
 * middleware sending a signed-in browser away from the sign-in page: the
 * middleware and the pages each keep a few seconds of answers, so just after
 * a device is signed out the middleware can still think it's on while the
 * page knows it isn't, and the two bounce the browser between them.
 */
export async function sessionStillOn(req: Request): Promise<boolean> {
  const secureCookie = (req.headers.get("cookie") ?? "").includes(
    "__Secure-authjs.session-token",
  );
  const token = await getToken({
    req,
    secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET,
    secureCookie,
  });
  if (!token?.id || token.invalid) return false;
  // Sessions from before tracking have no id; the database check covers them.
  if (typeof token.sid !== "string") return true;
  return (await checkSession(token.sid, { fresh: true })) !== "ended";
}
export { UserRole };
export { handleGoogleSignIn, type GoogleSignInProblem } from "./google";
