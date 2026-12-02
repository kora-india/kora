// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { Workbook } from "exceljs";
import {
  FIELD_LIBRARY,
  cleanOptions,
  customFieldKey,
  fieldForHeader,
  formatFieldValue,
  guessFieldFromColumn,
  parseFieldDate,
  parseFieldValue,
  publicExtraValues,
  type StudentFieldDef,
} from "../students/extra-fields";
import {
  guessColumnMapping,
  hasStudentDetails,
  normalizeImportRow,
} from "../student-import-helpers";
import { buildStudentsWorkbook, columnLetter } from "../students-template";
import { buildStudentsExport } from "../students-export";
import { readSpreadsheet } from "../read-spreadsheet";

const field = (over: Partial<StudentFieldDef>): StudentFieldDef => ({
  key: "f",
  label: "Field",
  type: "TEXT",
  options: [],
  required: false,
  showInList: false,
  ...over,
});

const house = field({
  key: "house",
  label: "House",
  type: "SELECT",
  options: ["Red", "Blue"],
});
const bpl = field({
  key: "bpl",
  label: "Below poverty line (BPL)",
  type: "YES_NO",
});
const joined = field({
  key: "admission_date",
  label: "Admission date",
  type: "DATE",
});
const income = field({
  key: "family_income",
  label: "Family annual income (₹)",
  type: "NUMBER",
});
const aadhaar = field({ key: "aadhaar", label: "Aadhaar number" });
const fatherName = field({ key: "father_name", label: "Father's name" });
const fatherPhone = field({ key: "father_phone", label: "Father's phone" });

describe("the field library", () => {
  it("has unique keys and fixed lists where government records need them", () => {
    const keys = FIELD_LIBRARY.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every((k) => !k.startsWith("c_"))).toBe(true);
    for (const f of FIELD_LIBRARY.filter((f) => f.type === "SELECT")) {
      expect(f.options!.length).toBeGreaterThan(1);
    }
    expect(FIELD_LIBRARY.find((f) => f.key === "aadhaar")?.sensitive).toBe(
      true,
    );
  });

  it("gives a school's own field a key that survives renaming", () => {
    expect(customFieldKey("Bus Pass No.", () => 0.5)).toMatch(
      /^c_bus_pass_no_[0-9a-z]{4}$/,
    );
    expect(customFieldKey("!!!", () => 0)).toBe("c_field_0000");
  });

  it("tidies a list of choices", () => {
    expect(cleanOptions("Red\n blue ,Red,, Green  Leaf")).toEqual([
      "Red",
      "blue",
      "Green Leaf",
    ]);
  });
});

describe("checking a value", () => {
  it("reads choices without minding case, and refuses others", () => {
    expect(parseFieldValue(house, "red")).toEqual({ ok: true, value: "Red" });
    expect(parseFieldValue(house, "Purple")).toEqual({
      ok: false,
      error: "House must be one of: Red, Blue",
    });
  });

  it("reads yes and no the ways people write them", () => {
    for (const yes of ["Yes", "Y", "true", "1", "Haan", true]) {
      expect(parseFieldValue(bpl, yes)).toEqual({ ok: true, value: true });
    }
    for (const no of ["no", "N", "0", "nahi", false]) {
      expect(parseFieldValue(bpl, no)).toEqual({ ok: true, value: false });
    }
    expect(parseFieldValue(bpl, "maybe").ok).toBe(false);
  });

  it("stores dates as YYYY-MM-DD from forms, sheets and Excel numbers", () => {
    expect(parseFieldValue(joined, "01/04/2026")).toEqual({
      ok: true,
      value: "2026-04-01",
    });
    expect(parseFieldValue(joined, "2026-04-01")).toEqual({
      ok: true,
      value: "2026-04-01",
    });
    expect(parseFieldValue(joined, "46113")).toEqual({
      ok: true,
      value: "2026-04-01",
    });
    expect(parseFieldValue(joined, "31/02/2026").ok).toBe(false);
    expect(parseFieldDate("2026-4-1")).toBe("2026-04-01");
  });

  it("reads numbers with rupee signs and commas", () => {
    expect(parseFieldValue(income, "₹2,40,000")).toEqual({
      ok: true,
      value: 240000,
    });
    expect(parseFieldValue(income, "lots").ok).toBe(false);
  });

  it("checks Aadhaar's check digit", () => {
    expect(parseFieldValue(aadhaar, "2345 6789 0124")).toEqual({
      ok: true,
      value: "234567890124",
    });
    expect(parseFieldValue(aadhaar, "234567890123").ok).toBe(false);
  });

  it("treats blank as no value", () => {
    expect(parseFieldValue(house, "  ")).toEqual({ ok: true, value: null });
    expect(parseFieldValue(house, null)).toEqual({ ok: true, value: null });
  });
});

describe("showing a value", () => {
  it("reads naturally", () => {
    expect(formatFieldValue(bpl, true)).toBe("Yes");
    expect(formatFieldValue(joined, "2026-04-01")).toBe("01/04/2026");
    expect(formatFieldValue(income, 240000)).toBe("2,40,000");
    expect(formatFieldValue(aadhaar, { enc: "x", last4: "0124" })).toBe(
      "XXXX XXXX 0124",
    );
    expect(formatFieldValue(house, undefined)).toBe("");
  });

  it("never sends an encrypted value to the browser", () => {
    expect(
      publicExtraValues({
        house: "Red",
        bpl: false,
        aadhaar: { enc: "v1.secret", last4: "0124" },
      }),
    ).toEqual({ house: "Red", bpl: false, aadhaar: "XXXX XXXX 0124" });
    expect(publicExtraValues(null)).toEqual({});
  });
});

describe("making a field from a spreadsheet column", () => {
  it("guesses its type from the values", () => {
    expect(
      guessFieldFromColumn(["Red", "Blue", "red", "Green", "Blue", "Red", ""]),
    ).toEqual({
      type: "SELECT",
      options: ["Blue", "Green", "Red"],
    });
    // A short column with a repeat is a list too.
    expect(guessFieldFromColumn(["North", "South", "North"])).toEqual({
      type: "SELECT",
      options: ["North", "South"],
    });
    // Every value different is text.
    expect(guessFieldFromColumn(["Asha", "Ravi", "Meera"]).type).toBe("TEXT");
    expect(guessFieldFromColumn(["Yes", "No", "yes"]).type).toBe("YES_NO");
    expect(guessFieldFromColumn(["01/04/2026", "15/06/2025"]).type).toBe(
      "DATE",
    );
    expect(
      guessFieldFromColumn(["120000", "95,000", "300000", "1,20,000"]).type,
    ).toBe("NUMBER");
    expect(guessFieldFromColumn(["9876543210", "9123456780"]).type).toBe(
      "TEXT",
    );
    expect(
      guessFieldFromColumn(["Loves cricket", "Plays the flute"]).type,
    ).toBe("TEXT");
  });
});

describe("importing the school's fields", () => {
  const fields = [house, bpl, fatherName, fatherPhone];

  it("matches headers that name a field, before the built-in rules", () => {
    expect(fieldForHeader("HOUSE", fields)).toBe(house);
    expect(
      guessColumnMapping(
        ["Student Name", "House", "Father's phone", "Phone"],
        fields,
      ),
    ).toEqual({
      "Student Name": "name",
      House: "x:house",
      "Father's phone": "x:father_phone",
      Phone: "parentPhone",
    });
  });

  it("reads each row's values, and lets the father's details stand in for the parent's", () => {
    const mapping = guessColumnMapping(
      [
        "Student Name",
        "Father's name",
        "Father's phone",
        "House",
        "Below poverty line (BPL)",
      ],
      fields,
    );
    const row = normalizeImportRow(
      {
        "Student Name": "Asha",
        "Father's name": "Ravi Kumar",
        "Father's phone": "9876543210",
        House: "Blue",
        "Below poverty line (BPL)": "",
      },
      mapping,
      fields,
    );
    expect(row).toMatchObject({
      name: "Asha",
      parentName: "Ravi Kumar",
      parentPhone: "9876543210",
      extra: {
        father_name: "Ravi Kumar",
        father_phone: "9876543210",
        house: "Blue",
      },
    });
    expect(row.extra).not.toHaveProperty("bpl");
  });

  it("copies a Father Name column the built-in rules took into the school's field", () => {
    const row = normalizeImportRow(
      { "Father Name": "Ravi" },
      { "Father Name": "fatherName" },
      fields,
    );
    expect(row).toMatchObject({
      parentName: "Ravi",
      extra: { father_name: "Ravi" },
    });
    // Without the field switched on, nothing extra is kept.
    expect(
      normalizeImportRow(
        { "Father Name": "Ravi" },
        { "Father Name": "fatherName" },
      ).extra,
    ).toBeUndefined();
  });

  it("counts a row with only the school's fields as a student row", () => {
    expect(hasStudentDetails({ class: "5", extra: { house: "Red" } })).toBe(
      true,
    );
  });
});

describe("the template and the export", () => {
  const fields = [
    house,
    bpl,
    field({ key: "c_hobby", label: "Hobby", required: true }),
  ];

  it("names columns past Z", () => {
    expect([1, 26, 27, 52, 53].map(columnLetter)).toEqual([
      "A",
      "Z",
      "AA",
      "AZ",
      "BA",
    ]);
  });

  it("adds the school's fields as columns with their lists, and they import back", async () => {
    const book = new Workbook();
    await book.xlsx.load(
      await (
        await buildStudentsWorkbook({
          classes: [{ name: "Class 5", sections: ["A"] }],
          fields,
        })
      ).xlsx.writeBuffer(),
    );
    const sheet = book.getWorksheet("Students")!;
    const headers = (sheet.getRow(1).values as string[]).slice(1);
    expect(headers.slice(-3)).toEqual([
      "House",
      "Below poverty line (BPL)",
      "Hobby",
    ]);
    const col = (h: string) => headers.indexOf(h) + 1;
    const houseList = sheet.getCell(2, col("House")).dataValidation;
    expect(houseList).toMatchObject({ type: "list", errorStyle: "stop" });
    expect(
      sheet.getCell(2, col("Below poverty line (BPL)")).dataValidation?.type,
    ).toBe("list");
    // Required fields are marked like the built-in required ones.
    expect(sheet.getCell(1, col("Hobby")).note).toBeTruthy();
    const instructions = book.getWorksheet("Instructions")!;
    const text = instructions.getColumn(1).values.join(" ");
    expect(text).toContain("Below poverty line (BPL) (Yes or No)");

    // Filled in and read back the way the import reads it.
    sheet.getRow(2).values = Object.assign([], {
      [col("Student Name")]: "Asha",
      [col("House")]: "Red",
      [col("Below poverty line (BPL)")]: "Yes",
      [col("Hobby")]: "Chess",
    });
    const file = new File([await book.xlsx.writeBuffer()], "s.xlsx");
    const { headers: read, rows } = await readSpreadsheet(file);
    const mapping = guessColumnMapping(read, fields);
    expect(normalizeImportRow(rows[0].cells, mapping, fields).extra).toEqual({
      house: "Red",
      bpl: "Yes",
      c_hobby: "Chess",
    });
  });

  it("exports students with the school's fields, sensitive ones masked", async () => {
    const book = await buildStudentsExport(
      [
        {
          name: "Asha",
          admissionNumber: "A-1",
          class: { name: "Class 5" },
          section: { name: "A" },
          gender: "FEMALE",
          dateOfBirth: "2016-05-02T00:00:00.000Z",
          parentPhone: "0987654321",
          extraFields: { house: "Red", bpl: true, aadhaar: "XXXX XXXX 0124" },
        },
      ],
      [house, bpl, aadhaar],
    );
    const sheet = book.getWorksheet("Students")!;
    const headers = (sheet.getRow(1).values as string[]).slice(1);
    const row = (sheet.getRow(2).values as string[]).slice(1);
    const at = (h: string) => row[headers.indexOf(h)];
    expect([
      at("Student Name"),
      at("Gender"),
      at("Date of Birth"),
      at("Parent Phone"),
    ]).toEqual(["Asha", "Female", "02/05/2016", "0987654321"]);
    expect([
      at("House"),
      at("Below poverty line (BPL)"),
      at("Aadhaar number"),
    ]).toEqual(["Red", "Yes", "XXXX XXXX 0124"]);
  });
});
