import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

// The real sign-in code, not the global @schoolos/auth mock (src/test/setup.ts).
vi.unmock("@schoolos/auth");

import { authConfig, handleGoogleSignIn } from "@schoolos/auth";
import { prisma, purgeSchool } from "@schoolos/db";
import bcrypt from "bcryptjs";

const tag = Math.random().toString(36).slice(2, 8);
const schoolId = `google-${tag}`;
const mail = (who: string) => `${who}-${tag}@example.com`;
const google = (email: string, extra: Record<string, unknown> = {}) => ({
  email,
  email_verified: true,
  name: "From Google",
  picture: "https://lh3.googleusercontent.com/a/photo",
  ...extra,
});

describe("signing in with Google", () => {
  let teacherId: string;

  beforeAll(async () => {
    await prisma.school.create({
      data: { id: schoolId, name: "Google School", subdomain: schoolId },
    });
    teacherId = (
      await prisma.user.create({
        data: {
          email: mail("teacher"),
          name: "Priya Teacher",
          password: await bcrypt.hash("temporary-123", 10),
          role: "TEACHER",
          schoolId,
          mustChangePassword: true,
        },
      })
    ).id;
    await prisma.user.createMany({
      data: [
        {
          email: mail("off"),
          name: "Turned Off",
          password: "x",
          role: "TEACHER",
          schoolId,
          isActive: false,
        },
        {
          email: mail("super"),
          name: "Platform",
          password: "x",
          role: "SUPER_ADMIN",
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.activityLog.deleteMany({
      where: { actorName: { in: ["From Google"] } },
    });
    await prisma.user.deleteMany({
      where: { email: { contains: `-${tag}@` } },
    });
    await purgeSchool(prisma, schoolId);
  });

  it("needs an email Google has verified", async () => {
    expect(
      await handleGoogleSignIn(google(mail("x"), { email_verified: false })),
    ).toEqual({
      ok: false,
      problem: "GoogleEmailUnverified",
    });
    expect(await handleGoogleSignIn(null)).toEqual({
      ok: false,
      problem: "GoogleEmailUnverified",
    });
  });

  it("makes no account for a new email unless signing up", async () => {
    expect(await handleGoogleSignIn(google(mail("new")))).toEqual({
      ok: false,
      problem: "GoogleNoAccount",
    });
    expect(await prisma.user.count({ where: { email: mail("new") } })).toBe(0);
  });

  it("signs a new school admin up, with no school and no usable password", async () => {
    const res = await handleGoogleSignIn(
      google(mail("Founder").toUpperCase()),
      {
        allowSignUp: true,
      },
    );
    expect(res).toMatchObject({
      ok: true,
      user: {
        email: mail("founder"),
        name: "From Google",
        role: "SCHOOL_ADMIN",
        schoolId: null,
      },
    });
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: mail("founder") },
    });
    expect(user.image).toBe("https://lh3.googleusercontent.com/a/photo");
    expect(await bcrypt.compare("", user.password)).toBe(false);
    expect(
      await prisma.activityLog.count({
        where: { actorId: user.id, action: "auth.signup" },
      }),
    ).toBe(1);
  });

  it("signs an existing login in by email, whatever its case, and retires a temporary password", async () => {
    const res = await handleGoogleSignIn(google(mail("TEACHER")));
    expect(res).toMatchObject({
      ok: true,
      user: {
        id: teacherId,
        role: "TEACHER",
        schoolId,
        mustChangePassword: false,
      },
    });
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: teacherId },
    });
    expect(user.mustChangePassword).toBe(false);
    expect(user.passwordChangedAt).not.toBeNull();
    // The temporary password the admin set no longer works.
    expect(await bcrypt.compare("temporary-123", user.password)).toBe(false);
    expect(user.name).toBe("Priya Teacher");
    expect(
      await prisma.activityLog.findFirst({
        where: { actorId: teacherId, action: "auth.login" },
        select: { summary: true },
      }),
    ).toEqual({ summary: "Signed in with Google" });
  });

  it("refuses a turned-off login, a suspended school and the super admin", async () => {
    expect(await handleGoogleSignIn(google(mail("off")))).toEqual({
      ok: false,
      problem: "GoogleAccountDisabled",
    });
    expect(await handleGoogleSignIn(google(mail("super")))).toEqual({
      ok: false,
      problem: "GoogleNotForSuperAdmin",
    });
    await prisma.school.update({
      where: { id: schoolId },
      data: { isActive: false },
    });
    expect(await handleGoogleSignIn(google(mail("teacher")))).toEqual({
      ok: false,
      problem: "GoogleAccountDisabled",
    });
    await prisma.school.update({
      where: { id: schoolId },
      data: { isActive: true },
    });
  });

  it("gives the session the Kora account's role and school, not Google's", async () => {
    const user: Record<string, unknown> = {
      id: "google-sub-123",
      email: mail("teacher"),
    };
    const account = {
      provider: "google",
      type: "oidc",
      providerAccountId: "123",
    } as any;
    const allowed = await authConfig.callbacks!.signIn!({
      user: user as any,
      account,
      profile: google(mail("teacher")) as any,
    } as any);
    expect(allowed).toBe(true);
    const token = await authConfig.callbacks!.jwt!({
      token: { email: mail("teacher") },
      user: user as any,
      account,
      trigger: "signIn",
    } as any);
    expect(token).toMatchObject({ id: teacherId, role: "TEACHER", schoolId });

    // A refusal sends the person back to the login page with the reason.
    expect(
      await authConfig.callbacks!.signIn!({
        user: { email: mail("nobody") } as any,
        account,
        profile: google(mail("nobody")) as any,
      } as any),
    ).toBe("/login?error=GoogleNoAccount");
  });
});
