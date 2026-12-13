import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
// Next.js resolves "server-only" at build time; vitest can't.
vi.mock("server-only", () => ({}));
import { prisma, purgeSchool } from "@schoolos/db";
import { auth } from "@schoolos/auth";
import { ROLE_DEFAULT_PERMISSIONS, UserRole } from "@schoolos/types";
import { searchSchool, type SearchHit } from "../search";

const tag = Math.random().toString(36).slice(2, 8);
const schoolId = `search-${tag}`;
const otherSchoolId = `search-other-${tag}`;
const ids: Record<string, string> = {};

const signInAs = (who: "admin" | "teacher" | "accountant") =>
  vi.mocked(auth).mockResolvedValue({
    user: {
      id: ids[who],
      schoolId,
      role: {
        admin: "SCHOOL_ADMIN",
        teacher: "TEACHER",
        accountant: "ACCOUNTANT",
      }[who],
      name: who,
    },
  } as any);

const search = async (q: string) => {
  const res = await searchSchool(q);
  if ("error" in res) throw new Error(res.error);
  return res.hits;
};
const titles = (hits: SearchHit[], kind?: SearchHit["kind"]) =>
  hits.filter((h) => !kind || h.kind === kind).map((h) => h.title);

describe("search", () => {
  beforeAll(async () => {
    for (const id of [schoolId, otherSchoolId]) {
      await prisma.school.create({ data: { id, name: id, subdomain: id } });
    }
    const user = async (role: UserRole, who: string) =>
      (
        await prisma.user.create({
          data: {
            email: `${who}-${tag}@example.com`,
            name: who,
            password: "x",
            role,
            schoolId,
            permissions:
              role === UserRole.SCHOOL_ADMIN
                ? undefined
                : (ROLE_DEFAULT_PERMISSIONS as any)[role],
          },
        })
      ).id;
    ids.admin = await user(UserRole.SCHOOL_ADMIN, "admin");
    ids.teacher = await user(UserRole.TEACHER, "teacher");
    ids.accountant = await user(UserRole.ACCOUNTANT, "accountant");

    const place = async (school: string) => {
      const klass = await prisma.class.create({
        data: { schoolId: school, name: "Class 5", grade: 5 },
      });
      const section = await prisma.section.create({
        data: { schoolId: school, classId: klass.id, name: "A" },
      });
      return { classId: klass.id, sectionId: section.id };
    };
    const here = await place(schoolId);
    const there = await place(otherSchoolId);
    let n = 0;
    const student = (
      name: string,
      extra: Partial<{ parentPhone: string; isActive: boolean }> = {},
      school = schoolId,
      where = here,
    ) =>
      prisma.student.create({
        data: {
          schoolId: school,
          ...where,
          name,
          rollNumber: String(++n),
          admissionNumber: `ADM-${tag}-${n}`,
          parentName: `Parent of ${name}`,
          parentPhone: "90000 00000",
          ...extra,
        },
      });

    ids.priyanka = (
      await student("Priyanka Sharma", { parentPhone: "+91 98765 43210" })
    ).id;
    ids.rahul = (await student("Rahul Sharma")).id;
    await student("Priya Verma");
    await student("Mohit Sharma", { isActive: false });
    await student("Priyanka Sharma Elsewhere", {}, otherSchoolId, there);

    const teacherUser = await prisma.user.create({
      data: {
        email: `amit-${tag}@example.com`,
        name: "Amit Kumar",
        password: "x",
        role: UserRole.TEACHER,
        schoolId,
      },
    });
    ids.amit = (
      await prisma.teacher.create({
        data: {
          schoolId,
          userId: teacherUser.id,
          name: "Amit Kumar",
          email: teacherUser.email,
          subject: "Maths",
        },
      })
    ).id;
    await prisma.staff.create({
      data: {
        schoolId,
        name: "Ramesh Yadav",
        phone: "9811122233",
        occupation: "Driver",
      },
    });
    await prisma.paymentTransaction.create({
      data: {
        schoolId,
        studentId: ids.priyanka,
        amount: 1500,
        receiptNo: `RCP-${tag}-0042`,
        date: new Date("2026-12-01T06:00:00Z"),
      },
    });
  });

  afterAll(async () => {
    await prisma.paymentTransaction.deleteMany({ where: { schoolId } });
    await purgeSchool(prisma, schoolId);
    await purgeSchool(prisma, otherSchoolId);
    await prisma.user.deleteMany({
      where: { email: { contains: `-${tag}@` } },
    });
  });

  it("finds names spelled a little differently", async () => {
    signInAs("admin");
    expect(titles(await search("Prianka"), "student")).toContain(
      "Priyanka Sharma",
    );
    expect(titles(await search("Shrma"), "student")).toEqual(
      expect.arrayContaining(["Priyanka Sharma", "Rahul Sharma"]),
    );
    expect(titles(await search("Amit Kumr"), "teacher")).toEqual([
      "Amit Kumar",
    ]);
  });

  it("puts an exact match first", async () => {
    signInAs("admin");
    expect(titles(await search("Rahul Sharma"), "student")[0]).toBe(
      "Rahul Sharma",
    );
    // A name starting with the words beats one merely spelled alike.
    const priya = titles(await search("Priya"), "student");
    expect(priya.slice(0, 2).sort()).toEqual(
      ["Priya Verma", "Priyanka Sharma"].sort(),
    );
  });

  it("finds students by admission, roll and parent's phone number", async () => {
    signInAs("admin");
    const byAdmission = await search(`ADM-${tag}-2`);
    expect(byAdmission[0]).toMatchObject({ title: "Rahul Sharma" });

    // Written differently from how it was saved: no +91, no spaces.
    const byPhone = await search("9876543210");
    expect(byPhone[0]).toMatchObject({ title: "Priyanka Sharma" });
    expect(byPhone[0].detail).toContain("Parent: Parent of Priyanka Sharma");
    expect(titles(await search("43210"), "student")).toEqual([
      "Priyanka Sharma",
    ]);
  });

  it("finds teachers, staff and receipts", async () => {
    signInAs("admin");
    expect(await search("Ramesh")).toEqual([
      expect.objectContaining({
        kind: "staff",
        detail: "Driver",
        href: "/teachers?tab=staff&q=Ramesh+Yadav",
      }),
    ]);
    const [receipt] = await search(`${tag}-0042`);
    expect(receipt).toMatchObject({
      kind: "receipt",
      receiptNo: `RCP-${tag}-0042`,
    });
    // It opens in place, not on another page.
    expect(receipt.href).toBeUndefined();
    expect(receipt.detail).toContain("Priyanka Sharma");
    expect(receipt.detail).toContain("1 Dec 2026");
  });

  it("leaves out other schools and students who have left", async () => {
    signInAs("admin");
    const hits = await search("Sharma");
    expect(titles(hits)).not.toContain("Priyanka Sharma Elsewhere");
    expect(titles(hits)).not.toContain("Mohit Sharma");
  });

  it("opens profiles for those who may, and the list for the rest", async () => {
    signInAs("admin");
    const [student] = await search("Priyanka");
    expect(student.href).toBe(
      `/students?q=ADM-${tag}-1&student=${ids.priyanka}`,
    );
    expect((await search("Amit"))[0].href).toBe(`/teachers/${ids.amit}`);

    // An accountant sees the student list but can't open profiles.
    signInAs("accountant");
    const seen = await search("Priyanka");
    expect(seen[0].href).toBe(`/students?q=ADM-${tag}-1`);
  });

  it("finds only what each person's permissions let them see", async () => {
    // Teachers: students, but not staff or receipts by default.
    signInAs("teacher");
    expect(new Set((await search("Ramesh")).map((h) => h.kind))).toEqual(
      new Set(),
    );
    expect(await search(`${tag}-0042`)).toEqual([]);
    const forTeacher = await search("Priyanka");
    expect(new Set(forTeacher.map((h) => h.kind))).toEqual(
      new Set(["student"]),
    );
    expect(forTeacher[0].title).toBe("Priyanka Sharma");

    // Accountants: receipts and students, but not staff.
    signInAs("accountant");
    expect(await search("Amit")).toEqual([]);
    expect((await search(`${tag}-0042`))[0].kind).toBe("receipt");

    // A permission taken away applies at once.
    await prisma.user.update({
      where: { id: ids.accountant },
      data: {
        permissions: {
          ...ROLE_DEFAULT_PERMISSIONS[UserRole.ACCOUNTANT],
          fees: "none",
        },
      },
    });
    expect(await search(`${tag}-0042`)).toEqual([]);
  });

  it("treats % and _ as letters, and ignores one-letter searches", async () => {
    signInAs("admin");
    expect(await search("%%")).toEqual([]);
    expect(await search("__")).toEqual([]);
    expect(await search("P")).toEqual([]);
    expect(await searchSchool(42)).toEqual({ hits: [] });
  });

  it("needs a school login", async () => {
    vi.mocked(auth).mockResolvedValue(null as any);
    expect(await searchSchool("Priyanka")).toHaveProperty("error");
  });
});
