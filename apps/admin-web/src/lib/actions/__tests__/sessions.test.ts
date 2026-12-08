import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterAll,
  vi,
} from "vitest";
// Next.js resolves "server-only" at build time; vitest can't.
vi.mock("server-only", () => ({}));
import { prisma, purgeSchool } from "@schoolos/db";
import { auth } from "@schoolos/auth";
import {
  checkSession,
  createSession,
  resetSessionStoreForTests,
  sessionKeyOf,
} from "@schoolos/auth/sessions";
import crypto from "crypto";
import { deleteTeacher } from "../teachers";
import { deleteStaff } from "../staff";
import { resetPassword } from "../password-reset";
import {
  getMySessions,
  signOutMemberEverywhere,
  signOutMySession,
  signOutOtherSessions,
} from "../sessions";

const tag = Math.random().toString(36).slice(2, 8);
const schoolId = `devices-${tag}`;
const otherSchoolId = `devices-other-${tag}`;
const chrome =
  "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
const iphone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1";

/** Signs in as a user on "this device", which is the session `sid`. */
const signInAs = (
  id: string,
  role: string,
  school: string | null,
  sid?: string | null,
) =>
  vi.mocked(auth).mockResolvedValue({
    user: { id, schoolId: school, role, name: role },
    sessionKey: sid ? sessionKeyOf(sid) : undefined,
  } as any);

describe("where you're signed in", () => {
  let adminId: string;
  let teacherId: string;
  let strangerId: string;

  beforeAll(async () => {
    for (const id of [schoolId, otherSchoolId]) {
      await prisma.school.create({ data: { id, name: id, subdomain: id } });
    }
    const user = (role: string, school: string, who: string) =>
      prisma.user.create({
        data: {
          email: `${who}-${tag}@example.com`,
          name: who,
          password: "x",
          role: role as any,
          schoolId: school,
        },
      });
    adminId = (await user("SCHOOL_ADMIN", schoolId, "admin")).id;
    teacherId = (await user("TEACHER", schoolId, "teacher")).id;
    strangerId = (await user("TEACHER", otherSchoolId, "stranger")).id;
  });

  beforeEach(() => resetSessionStoreForTests());

  afterAll(async () => {
    await prisma.activityLog.deleteMany({ where: { schoolId } });
    await prisma.user.deleteMany({
      where: { email: { contains: `-${tag}@` } },
    });
    await purgeSchool(prisma, schoolId);
    await purgeSchool(prisma, otherSchoolId);
  });

  const teacher = () => ({ id: teacherId, schoolId, role: "TEACHER" });

  it("lists your devices and marks this one", async () => {
    const laptop = await createSession(teacher(), {
      method: "password",
      userAgent: chrome,
    });
    await new Promise((r) => setTimeout(r, 5));
    const phone = await createSession(teacher(), {
      method: "google",
      userAgent: iphone,
    });
    signInAs(teacherId, "TEACHER", schoolId, laptop);

    const res = await getMySessions();
    if ("error" in res) throw new Error(res.error);
    expect(res.tracked).toBe(true);
    expect(res.sessions.map((s) => [s.device, s.method, s.current])).toEqual([
      ["Safari on iPhone", "google", false],
      ["Chrome on Windows", "password", true],
    ]);
    // The browser never sees a session id.
    expect(JSON.stringify(res)).not.toContain(laptop!);
    expect(JSON.stringify(res)).not.toContain(phone!);
  });

  it("signs out one device", async () => {
    const laptop = await createSession(teacher(), { method: "password" });
    const phone = await createSession(teacher(), { method: "password" });
    signInAs(teacherId, "TEACHER", schoolId, laptop);
    expect(await signOutMySession(sessionKeyOf(phone!))).toEqual({
      success: true,
      current: false,
    });
    expect(await checkSession(phone!)).toBe("ended");
    expect(await checkSession(laptop!)).toBe("valid");
    // Signing out this device says so, so the page can sign out the browser.
    expect(await signOutMySession(sessionKeyOf(laptop!))).toEqual({
      success: true,
      current: true,
    });
  });

  it("can't sign out someone else's device", async () => {
    const theirs = await createSession(
      { id: strangerId, schoolId: otherSchoolId, role: "TEACHER" },
      { method: "password" },
    );
    const mine = await createSession(teacher(), { method: "password" });
    signInAs(teacherId, "TEACHER", schoolId, mine);
    await signOutMySession(sessionKeyOf(theirs!));
    expect(await checkSession(theirs!)).toBe("valid");
  });

  it("signs out everywhere else", async () => {
    const here = await createSession(teacher(), { method: "password" });
    const a = await createSession(teacher(), { method: "password" });
    const b = await createSession(teacher(), { method: "password" });
    signInAs(teacherId, "TEACHER", schoolId, here);
    expect(await signOutOtherSessions()).toEqual({ success: true, ended: 2 });
    expect([
      await checkSession(here!),
      await checkSession(a!),
      await checkSession(b!),
    ]).toEqual(["valid", "ended", "ended"]);
  });

  it("lets a school admin sign a teacher out everywhere, at their own school only", async () => {
    const t1 = await createSession(teacher(), { method: "password" });
    const t2 = await createSession(teacher(), { method: "password" });
    const stranger = await createSession(
      { id: strangerId, schoolId: otherSchoolId, role: "TEACHER" },
      { method: "password" },
    );

    signInAs(teacherId, "TEACHER", schoolId);
    expect(await signOutMemberEverywhere(teacherId)).toHaveProperty("error");

    signInAs(adminId, "SCHOOL_ADMIN", schoolId);
    expect(await signOutMemberEverywhere(strangerId)).toEqual({
      error: "That login isn't in your school",
    });
    expect(await checkSession(stranger!)).toBe("valid");

    expect(await signOutMemberEverywhere(teacherId)).toEqual({
      success: true,
      ended: 2,
    });
    expect([await checkSession(t1!), await checkSession(t2!)]).toEqual([
      "ended",
      "ended",
    ]);
    expect(
      await prisma.activityLog.count({
        where: {
          schoolId,
          action: "auth.sign_out_everywhere",
          entityId: teacherId,
        },
      }),
    ).toBe(1);
  });
});

// A tracked session reads the database only every 30 minutes, so whatever
// should sign someone out has to end their sessions itself.
describe("what signs people out at once", () => {
  const leaveSchool = `leavers-${tag}`;
  let adminId: string;

  beforeAll(async () => {
    await prisma.school.create({
      data: { id: leaveSchool, name: leaveSchool, subdomain: leaveSchool },
    });
    adminId = (
      await prisma.user.create({
        data: {
          email: `leave-admin-${tag}@example.com`,
          name: "Admin",
          password: "x",
          role: "SCHOOL_ADMIN",
          schoolId: leaveSchool,
        },
      })
    ).id;
  });

  beforeEach(() => {
    resetSessionStoreForTests();
    signInAs(adminId, "SCHOOL_ADMIN", leaveSchool);
  });

  afterAll(async () => {
    await prisma.activityLog.deleteMany({ where: { schoolId: leaveSchool } });
    await purgeSchool(prisma, leaveSchool);
    await prisma.user.deleteMany({
      where: { email: { contains: `-${tag}@` } },
    });
  });

  const login = async (who: string, role: "TEACHER" | "ACCOUNTANT") => {
    const user = await prisma.user.create({
      data: {
        email: `${who}-${tag}@example.com`,
        name: who,
        password: "x",
        role,
        schoolId: leaveSchool,
      },
    });
    const sid = await createSession(
      { id: user.id, schoolId: leaveSchool, role },
      { method: "password" },
    );
    return { user, sid: sid! };
  };

  it("removing a teacher", async () => {
    const { user, sid } = await login("leaving-teacher", "TEACHER");
    const teacher = await prisma.teacher.create({
      data: {
        schoolId: leaveSchool,
        userId: user.id,
        name: user.name,
        email: user.email,
        subject: "Maths",
      },
    });
    expect(await deleteTeacher(teacher.id)).toMatchObject({ success: true });
    expect(await checkSession(sid)).toBe("ended");
  });

  it("removing a staff member who signs in", async () => {
    const { user, sid } = await login("leaving-accountant", "ACCOUNTANT");
    const staff = await prisma.staff.create({
      data: {
        schoolId: leaveSchool,
        userId: user.id,
        name: user.name,
        phone: "9876543210",
        occupation: "Accountant",
      },
    });
    expect(await deleteStaff(staff.id)).toMatchObject({ success: true });
    expect(await checkSession(sid)).toBe("ended");
  });

  it("resetting a forgotten password", async () => {
    const { user, sid } = await login("forgetful", "TEACHER");
    const token = "reset-" + tag;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetToken: crypto.createHash("sha256").update(token).digest("hex"),
        resetTokenExpiry: new Date(Date.now() + 60_000),
      },
    });
    expect(
      await resetPassword({
        token,
        newPassword: "a-new-password",
        confirmPassword: "a-new-password",
      }),
    ).toMatchObject({ success: true });
    expect(await checkSession(sid)).toBe("ended");
  });
});
