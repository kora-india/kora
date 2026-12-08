import crypto from "crypto";
import bcrypt from "bcryptjs";
import { recordAuthEvent } from "./events";
import { endUserSessions } from "./sessions";

/**
 * Signing in with Google.
 *
 * A Google account opens the Kora login with the same email, once Google has
 * verified that email. A new email gets an account only when the person
 * started from the sign-up page (`allowSignUp`): a school admin with no
 * school yet, who goes on to set the school up, as with email sign-up.
 *
 * The platform's super admin signs in with a password only.
 */

/** Why a Google sign-in was refused; the login page explains each. */
export type GoogleSignInProblem =
  | "GoogleEmailUnverified"
  | "GoogleNoAccount"
  | "GoogleAccountDisabled"
  | "GoogleNotForSuperAdmin";

export interface GoogleProfile {
  email?: string | null;
  email_verified?: boolean | null;
  name?: string | null;
  picture?: string | null;
}

export interface GoogleSignedInUser {
  id: string;
  email: string;
  name: string;
  role: string;
  schoolId: string | null;
  image: string | null;
  mustChangePassword: boolean;
}

/** A password hash nobody knows, for accounts that sign in with Google. */
async function unusablePassword() {
  return bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
}

export async function handleGoogleSignIn(
  profile: GoogleProfile | null | undefined,
  {
    allowSignUp = false,
    request,
  }: {
    allowSignUp?: boolean;
    request?: { ip: string | null; userAgent: string | null };
  } = {},
): Promise<
  | { ok: true; user: GoogleSignedInUser }
  | { ok: false; problem: GoogleSignInProblem }
> {
  const email = profile?.email?.trim().toLowerCase();
  if (!email || profile?.email_verified !== true) {
    return { ok: false, problem: "GoogleEmailUnverified" };
  }

  const { prisma } = await import("@schoolos/db");
  let user = await prisma.user.findUnique({
    where: { email },
    include: { school: { select: { isActive: true } } },
  });

  if (!user) {
    if (!allowSignUp) return { ok: false, problem: "GoogleNoAccount" };
    const created = await prisma.user.create({
      data: {
        email,
        name: profile?.name?.trim() || email.split("@")[0],
        password: await unusablePassword(),
        role: "SCHOOL_ADMIN",
        image: profile?.picture ?? null,
        mustChangePassword: false,
        passwordChangedAt: new Date(),
      },
    });
    await recordAuthEvent(
      created,
      "auth.signup",
      "Signed up with Google",
      request,
    );
    return {
      ok: true,
      user: {
        id: created.id,
        email: created.email,
        name: created.name,
        role: created.role,
        schoolId: created.schoolId,
        image: created.image,
        mustChangePassword: false,
      },
    };
  }

  if (user.role === "SUPER_ADMIN") {
    return { ok: false, problem: "GoogleNotForSuperAdmin" };
  }
  if (!user.isActive || (user.school && !user.school.isActive)) {
    await recordAuthEvent(
      user,
      "auth.login_blocked",
      user.isActive
        ? "Google sign-in blocked: the school account is suspended"
        : "Google sign-in blocked: this login is deactivated",
      request,
    );
    return { ok: false, problem: "GoogleAccountDisabled" };
  }

  // A login still on the temporary password someone else set: proving the
  // email with Google is enough, and that password stops working. (Asking
  // for it would leave anyone who never had it stuck.)
  if (user.mustChangePassword) {
    user = await prisma.user.update({
      where: { id: user.id },
      data: {
        password: await unusablePassword(),
        mustChangePassword: false,
        // Ends sessions opened with the temporary password.
        passwordChangedAt: new Date(Date.now() - 1000),
      },
      include: { school: { select: { isActive: true } } },
    });
    await endUserSessions(user.id);
  }
  if (!user.image && profile?.picture) {
    await prisma.user.update({
      where: { id: user.id },
      data: { image: profile.picture },
    });
  }

  await recordAuthEvent(user, "auth.login", "Signed in with Google", request);
  return {
    ok: true,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      schoolId: user.schoolId,
      image: user.image ?? profile?.picture ?? null,
      mustChangePassword: false,
    },
  };
}
