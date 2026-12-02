import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
// Next.js resolves "server-only" at build time; vitest can't.
vi.mock("server-only", () => ({}));
import { prisma, purgeSchool } from "@schoolos/db";
import { auth } from "@schoolos/auth";
import {
  createStudentField,
  enableLibraryField,
  getStudentFieldSettings,
  moveStudentField,
  setStudentFieldActive,
  updateStudentField,
} from "../student-fields";
import { createStudent, getStudentDetails, updateStudent } from "../students";
import { bulkImportStudents } from "../student-import";
import { decryptField } from "@/lib/field-crypto";

const schoolId = `fields-${Math.random().toString(36).slice(2, 8)}`;
const AADHAAR = "234567890124";

const signInAs = (id: string, role: string) =>
  vi.mocked(auth).mockResolvedValue({
    user: { id, schoolId, role, name: role },
  } as any);

describe("a school's own student fields", () => {
  let adminId: string;
  let teacherId: string;
  let classId: string;
  let sectionId: string;
  let hobbyKey: string;

  const fieldsByKey = async () =>
    Object.fromEntries(
      (await prisma.studentField.findMany({ where: { schoolId } })).map((f) => [
        f.key,
        f,
      ]),
    );
  const extraOf = async (id: string) =>
    (await prisma.student.findUniqueOrThrow({ where: { id } }))
      .extraFields as Record<string, any>;

  const student = (over: Record<string, unknown> = {}) => ({
    name: "Asha Verma",
    rollNumber: String(Math.floor(Math.random() * 1e6)),
    admissionNumber: `ADM-${Math.random().toString(36).slice(2, 8)}`,
    classId,
    sectionId,
    gender: "FEMALE",
    parentName: "Ravi Verma",
    parentPhone: "9876543210",
    ...over,
  });

  beforeAll(async () => {
    vi.stubEnv(
      "DATA_ENCRYPTION_KEY",
      "test-key-for-student-fields-0123456789abcdef",
    );
    await prisma.school.create({
      data: {
        id: schoolId,
        name: "Fields School",
        subdomain: schoolId,
        plan: "ENTERPRISE",
      },
    });
    const user = (role: "SCHOOL_ADMIN" | "TEACHER") =>
      prisma.user.create({
        data: {
          email: `${role}-${schoolId}@t.test`,
          name: role,
          password: "x",
          role,
          schoolId,
        },
      });
    adminId = (await user("SCHOOL_ADMIN")).id;
    teacherId = (await user("TEACHER")).id;
    classId = (
      await prisma.class.create({
        data: { schoolId, name: "Class 5", grade: 5 },
      })
    ).id;
    sectionId = (
      await prisma.section.create({ data: { schoolId, classId, name: "A" } })
    ).id;
    signInAs(adminId, "SCHOOL_ADMIN");
  });

  afterAll(async () => {
    await purgeSchool(prisma, schoolId);
  });

  describe("settings", () => {
    it("switches library fields on with their fixed lists, and back on after off", async () => {
      for (const key of ["religion", "house", "bpl", "aadhaar"]) {
        expect(await enableLibraryField(key)).toEqual({ success: true });
      }
      const fields = await fieldsByKey();
      expect(fields.religion).toMatchObject({
        label: "Religion",
        type: "SELECT",
      });
      expect(fields.religion.options).toContain("Hindu");

      await setStudentFieldActive(fields.bpl.id, false);
      expect((await fieldsByKey()).bpl.archivedAt).not.toBeNull();
      await enableLibraryField("bpl");
      expect((await fieldsByKey()).bpl.archivedAt).toBeNull();
      expect(
        await prisma.studentField.count({ where: { schoolId, key: "bpl" } }),
      ).toBe(1);

      expect(await enableLibraryField("not_a_field")).toEqual({
        error: "That field isn't in the library",
      });
    });

    it("makes the school's own fields, refusing clashing names and bad lists", async () => {
      const res = await createStudentField({
        label: "Hobby",
        type: "TEXT",
        showInList: true,
      });
      if (!("field" in res) || !res.field) throw new Error(JSON.stringify(res));
      hobbyKey = res.field.key;
      expect(hobbyKey).toMatch(/^c_hobby_/);

      expect(
        await createStudentField({ label: "hobby!", type: "TEXT" }),
      ).toEqual({
        error: `There's already a field called "Hobby"`,
      });
      expect(
        await createStudentField({ label: "Roll number", type: "TEXT" }),
      ).toEqual({
        error: `"Roll number" is already a built-in student field`,
      });
      expect(
        await createStudentField({
          label: "Club",
          type: "SELECT",
          options: ["Chess"],
        }),
      ).toEqual({
        error: "Add at least two choices",
      });
    });

    it("keeps a field's type, and a library list fixed unless it's meant to change", async () => {
      const fields = await fieldsByKey();
      await updateStudentField(fields.religion.id, {
        label: "Religion",
        options: ["Anything"],
        required: false,
        showInList: true,
      });
      expect((await fieldsByKey()).religion.options).toContain("Hindu");

      await updateStudentField(fields.house.id, {
        label: "House",
        options: ["Tagore", "Raman", "Bose"],
        required: false,
        showInList: true,
      });
      expect((await fieldsByKey()).house.options).toEqual([
        "Tagore",
        "Raman",
        "Bose",
      ]);
    });

    it("reorders fields", async () => {
      const { fields } = (await getStudentFieldSettings()) as any;
      const last = fields.filter((f: any) => !f.archived).at(-1);
      await moveStudentField(last.id, "up");
      const after = ((await getStudentFieldSettings()) as any).fields.filter(
        (f: any) => !f.archived,
      );
      expect(after.at(-2).id).toBe(last.id);
    });

    it("is the school admin's alone", async () => {
      signInAs(teacherId, "TEACHER");
      expect(await enableLibraryField("religion")).toEqual({
        error: "Unauthorized",
      });
      expect(await createStudentField({ label: "Pet", type: "TEXT" })).toEqual({
        error: "Unauthorized",
      });
      signInAs(adminId, "SCHOOL_ADMIN");
    });
  });

  describe("a student's values", () => {
    let id: string;

    it("are checked and saved with the student, Aadhaar encrypted", async () => {
      const res = await createStudent(
        student({
          extraFields: {
            religion: "hindu",
            house: "Raman",
            bpl: "Yes",
            aadhaar: AADHAAR,
            [hobbyKey]: "Chess",
          },
        }),
      );
      if (!("id" in res) || !res.id) throw new Error(JSON.stringify(res));
      id = res.id;
      const stored = await extraOf(id);
      expect(stored).toMatchObject({
        religion: "Hindu",
        house: "Raman",
        bpl: true,
        [hobbyKey]: "Chess",
      });
      expect(stored.aadhaar.last4).toBe("0124");
      expect(JSON.stringify(stored)).not.toContain(AADHAAR);
      expect(decryptField(stored.aadhaar.enc)).toBe(AADHAAR);
    });

    it("go to the browser with Aadhaar masked", async () => {
      const res = await getStudentDetails(id);
      if (!("student" in res)) throw new Error(JSON.stringify(res));
      expect((res.student as any).extraFields).toMatchObject({
        aadhaar: "XXXX XXXX 0124",
        house: "Raman",
      });
      expect(JSON.stringify(res)).not.toContain("enc");
    });

    it("are refused when wrong", async () => {
      expect(
        await createStudent(student({ extraFields: { house: "Purple" } })),
      ).toEqual({
        error: "House must be one of: Tagore, Raman, Bose",
      });
      expect(
        await createStudent(
          student({ extraFields: { aadhaar: "234567890123" } }),
        ),
      ).toEqual({
        error: "That isn't a valid Aadhaar number. Check the 12 digits.",
      });
    });

    it("keep Aadhaar when it's left blank, clear it on null, and keep fields not sent", async () => {
      const base = await prisma.student.findUniqueOrThrow({ where: { id } });
      const edit = (extraFields: Record<string, unknown>) =>
        updateStudent(id, {
          ...student({
            rollNumber: base.rollNumber,
            admissionNumber: base.admissionNumber,
          }),
          extraFields,
        });
      await edit({ aadhaar: "", house: "Bose" });
      expect(await extraOf(id)).toMatchObject({
        house: "Bose",
        aadhaar: { last4: "0124" },
        religion: "Hindu",
      });
      await edit({ aadhaar: null, house: "" });
      const after = await extraOf(id);
      expect(after).not.toHaveProperty("aadhaar");
      expect(after).not.toHaveProperty("house");
      expect(after.religion).toBe("Hindu");
    });

    it("must include a required field", async () => {
      const fields = await fieldsByKey();
      await updateStudentField(fields[hobbyKey].id, {
        label: "Hobby",
        required: true,
        showInList: true,
      });
      expect(await createStudent(student({ extraFields: {} }))).toEqual({
        error: "Hobby is required",
      });
      await updateStudentField(fields[hobbyKey].id, {
        label: "Hobby",
        required: false,
        showInList: true,
      });
    });

    it("stay saved when their field is turned off", async () => {
      const fields = await fieldsByKey();
      await setStudentFieldActive(fields.religion.id, false);
      const base = await prisma.student.findUniqueOrThrow({ where: { id } });
      await updateStudent(id, {
        ...student({
          rollNumber: base.rollNumber,
          admissionNumber: base.admissionNumber,
        }),
        extraFields: { religion: "Sikh" },
      });
      expect((await extraOf(id)).religion).toBe("Hindu");
      await setStudentFieldActive(fields.religion.id, true);
    });
  });

  describe("importing", () => {
    const row = (sheetRow: number, extra?: Record<string, string>) => ({
      sheetRow,
      name: `Pupil ${sheetRow}`,
      classId,
      sectionId,
      parentName: "Parent",
      parentPhone: "9000000000",
      extra,
    });

    it("saves valid values and reports bad ones by row", async () => {
      const res = await bulkImportStudents([
        row(2, { house: "tagore", bpl: "no", aadhaar: AADHAAR }),
        row(3, { house: "Purple" }),
        row(4, { bpl: "maybe" }),
      ]);
      expect(res).toMatchObject({ imported: 1, failed: 2 });
      expect(res.errors).toEqual([
        "Row 3: House must be one of: Tagore, Raman, Bose",
        "Row 4: Below poverty line (BPL) must be Yes or No",
      ]);
      const pupil = await prisma.student.findFirstOrThrow({
        where: { schoolId, name: "Pupil 2" },
      });
      const extra = pupil.extraFields as Record<string, any>;
      expect(extra).toMatchObject({
        house: "Tagore",
        bpl: false,
        aadhaar: { last4: "0124" },
      });
    });

    it("checks a required field only when the file has a column for it", async () => {
      const fields = await fieldsByKey();
      await updateStudentField(fields[hobbyKey].id, {
        label: "Hobby",
        required: true,
        showInList: true,
      });
      // A file without a Hobby column (an older template) still imports.
      expect(await bulkImportStudents([row(2)])).toMatchObject({
        imported: 1,
        failed: 0,
      });
      // One with the column needs it on every row.
      expect(
        await bulkImportStudents([
          row(2, { [hobbyKey]: "Chess" }),
          row(3, { house: "Bose" }),
        ]),
      ).toMatchObject({
        imported: 1,
        failed: 1,
        errors: ["Row 3: Hobby is required"],
      });
      await updateStudentField(fields[hobbyKey].id, {
        label: "Hobby",
        required: false,
        showInList: true,
      });
    });
  });
});
