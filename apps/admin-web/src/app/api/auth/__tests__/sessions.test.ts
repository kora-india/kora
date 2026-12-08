import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

// The real sign-in code, not the global @schoolos/auth mock (src/test/setup.ts).
vi.unmock("@schoolos/auth");

import {
  authConfig,
  DB_RECHECK_TRACKED_MS,
  DB_RECHECK_UNTRACKED_MS,
  sessionStillOn,
} from "@schoolos/auth";
import { encode } from "next-auth/jwt";
import { changeOwnPassword } from "@schoolos/auth/password";
import {
  checkSession,
  createSession,
  describeDevice,
  endSchoolSessions,
  endSession,
  endUserSessions,
  listUserSessions,
  resetSessionStoreForTests,
} from "@schoolos/auth/sessions";
import { prisma, purgeSchool } from "@schoolos/db";
import bcrypt from "bcryptjs";

const tag = Math.random().toString(36).slice(2, 8);
const teacher = {
  id: `user-${tag}`,
  schoolId: `school-${tag}`,
  role: "TEACHER",
};
const chrome =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

beforeEach(() => {
  vi.unstubAllEnvs();
  resetSessionStoreForTests();
});

describe("the session store", () => {
  it("names devices the way people say them", () => {
    expect(describeDevice(chrome)).toBe("Chrome on Windows");
    expect(
      describeDevice(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("Safari on iPhone");
    expect(describeDevice(null)).toBe("A browser");
  });

  it("keeps a session on until it's ended", async () => {
    const sid = await createSession(teacher, {
      method: "password",
      userAgent: chrome,
    });
    expect(sid).toBeTruthy();
    expect(await checkSession(sid!)).toBe("valid");
    await endSession(sid);
    expect(await checkSession(sid!)).toBe("ended");
  });

  it("without shared Redis, a session it never saw is unknown, not ended", async () => {
    // In development the middleware and the pages can have separate memory.
    expect(await checkSession("s_from-another-process")).toBe("unknown");
  });

  it("lists a user's sessions, newest first", async () => {
    const first = await createSession(teacher, {
      method: "password",
      userAgent: chrome,
    });
    await new Promise((r) => setTimeout(r, 5));
    const second = await createSession(teacher, {
      method: "google",
      userAgent: null,
    });
    const list = await listUserSessions(teacher.id);
    expect(list.map((s) => s.sid)).toEqual([second, first]);
    expect(list[1]).toMatchObject({
      device: "Chrome on Windows",
      method: "password",
      schoolId: teacher.schoolId,
    });
  });

  it("signs a user out everywhere, or everywhere but this device", async () => {
    const here = await createSession(teacher, { method: "password" });
    const there = await createSession(teacher, { method: "password" });
    await endUserSessions(teacher.id, { keep: here! });
    expect(await checkSession(here!)).toBe("valid");
    expect(await checkSession(there!)).toBe("ended");
    await endUserSessions(teacher.id);
    expect(await checkSession(here!)).toBe("ended");
    expect(await listUserSessions(teacher.id)).toEqual([]);
  });

  it("in production without Redis, tracks nothing and signs nobody out", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    resetSessionStoreForTests();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await createSession(teacher, { method: "password" })).toBeNull();
    expect(await checkSession("anything")).toBe("unknown");
  });
});

describe("sign-in with tracked sessions", () => {
  const jwt = authConfig.callbacks!.jwt!;
  const signIn = (provider = "credentials") =>
    jwt({
      token: {},
      user: {
        id: teacher.id,
        role: teacher.role,
        schoolId: teacher.schoolId,
        email: "t@example.com",
      } as any,
      account: {
        provider,
        type: provider === "google" ? "oidc" : "credentials",
        providerAccountId: "x",
      } as any,
      trigger: "signIn",
    } as any);
  const later = (token: any) => jwt({ token, trigger: undefined } as any);

  it("gives each sign-in its own session, ended by signing out", async () => {
    const token: any = await signIn();
    expect(token.sid).toEqual(expect.any(String));
    expect(await later(token)).toMatchObject({ id: teacher.id });

    await authConfig.events!.signOut!({ token } as any);
    const after: any = await later({ ...token });
    expect(after.invalid).toBe(true);
    expect(after.id).toBeUndefined();
  });

  it("asks afresh before sending a signed-in browser to the dashboard", async () => {
    // The middleware and the pages each keep a few seconds of answers. A
    // device signed out elsewhere must not look signed in to the middleware
    // while the dashboard sends it to /login, or the two bounce it forever.
    vi.stubEnv("AUTH_SECRET", "a-test-secret-that-is-long-enough-123");
    const token: any = await signIn();
    const cookie = `authjs.session-token=${await encode({
      token,
      secret: "a-test-secret-that-is-long-enough-123",
      salt: "authjs.session-token",
    })}`;
    const request = () =>
      new Request("http://localhost/login", { headers: { cookie } });
    expect(await checkSession(token.sid)).toBe("valid");
    expect(await sessionStillOn(request())).toBe(true);

    // Signed out by another instance, which has its own short-lived answers.
    vi.resetModules();
    const elsewhere = await import("@schoolos/auth/sessions");
    await elsewhere.endSession(token.sid);

    expect(await checkSession(token.sid)).toBe("valid"); // this instance's cached answer
    expect(await sessionStillOn(request())).toBe(false);
    expect(await checkSession(token.sid)).toBe("ended"); // and the fresh one is kept
  });

  // This teacher isn't in the database, so any database check signs them out.
  const minutesAgo = (ms: number) => Date.now() - ms;

  it("trusts Redis for a tracked session, reading the database only now and then", async () => {
    const token: any = await signIn();
    const recent = await later({
      ...token,
      lastChecked: minutesAgo(DB_RECHECK_UNTRACKED_MS + 60_000),
    });
    expect(recent).toMatchObject({ id: teacher.id });

    const due: any = await later({
      ...token,
      lastChecked: minutesAgo(DB_RECHECK_TRACKED_MS + 60_000),
    });
    expect(due.invalid).toBe(true);
  });

  it("asks the database every couple of minutes when Redis can't vouch", async () => {
    const untracked: any = await later({
      id: teacher.id,
      role: "TEACHER",
      schoolId: teacher.schoolId,
      lastChecked: minutesAgo(DB_RECHECK_UNTRACKED_MS + 60_000),
      issuedAt: Date.now(),
    });
    expect(untracked.invalid).toBe(true);

    // Redis down: the session can't be vouched for either.
    const token: any = await signIn();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    resetSessionStoreForTests();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const down: any = await later({
      ...token,
      lastChecked: minutesAgo(DB_RECHECK_UNTRACKED_MS + 60_000),
    });
    expect(down.invalid).toBe(true);
  });

  it("leaves tokens from before session tracking to the database check", async () => {
    const old: any = {
      id: teacher.id,
      role: "TEACHER",
      schoolId: teacher.schoolId,
      lastChecked: Date.now(),
      issuedAt: Date.now(),
    };
    expect(await later(old)).toMatchObject({ id: teacher.id });
  });
});

describe("events that end sessions", () => {
  const schoolId = `sessions-${tag}`;
  let userId: string;

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { schoolId } });
    await purgeSchool(prisma, schoolId);
  });

  it("changing a password signs out every session", async () => {
    await prisma.school.create({
      data: { id: schoolId, name: "Session School", subdomain: schoolId },
    });
    userId = (
      await prisma.user.create({
        data: {
          email: `teacher-${tag}@example.com`,
          name: "Asha",
          password: await bcrypt.hash("old-password-1", 10),
          role: "TEACHER",
          schoolId,
        },
      })
    ).id;
    const a = await createSession(
      { id: userId, schoolId, role: "TEACHER" },
      { method: "password" },
    );
    const b = await createSession(
      { id: userId, schoolId, role: "TEACHER" },
      { method: "password" },
    );
    expect(
      await changeOwnPassword(userId, {
        currentPassword: "old-password-1",
        newPassword: "new-password-2",
        confirmPassword: "new-password-2",
      }),
    ).toEqual({ success: true });
    expect(await checkSession(a!)).toBe("ended");
    expect(await checkSession(b!)).toBe("ended");
  });

  it("suspending a school signs out everyone in it", async () => {
    const s = await createSession(
      { id: userId, schoolId, role: "TEACHER" },
      { method: "password" },
    );
    await endSchoolSessions(schoolId);
    expect(await checkSession(s!)).toBe("ended");
  });
});
