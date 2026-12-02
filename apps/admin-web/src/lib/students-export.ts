/**
 * The student list as an Excel file: the built-in details, then the school's
 * own fields, one row per student in the list as filtered. Its columns match
 * the import template, so a sheet can be fixed up and imported again.
 * Built in the browser; sensitive values (Aadhaar) are only ever masked here.
 */

import { fillOf, saveWorkbook } from "@/lib/fees/fee-history-template";
import {
  formatFieldValue,
  type StudentFieldDef,
} from "@/lib/students/extra-fields";

const GENDER: Record<string, string> = {
  MALE: "Male",
  FEMALE: "Female",
  OTHER: "Other",
};

const dmy = (d: unknown) => {
  if (!d) return "";
  const date = new Date(d as string);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getUTCDate()).padStart(2, "0")}/${String(date.getUTCMonth() + 1).padStart(2, "0")}/${date.getUTCFullYear()}`;
};

export async function buildStudentsExport(
  students: any[],
  fields: StudentFieldDef[],
) {
  const { Workbook } = await import("exceljs");
  const book = new Workbook();
  const sheet = book.addWorksheet("Students", {
    views: [{ state: "frozen", xSplit: 2, ySplit: 1 }],
  });
  const columns: {
    header: string;
    width: number;
    value: (s: any) => unknown;
  }[] = [
    { header: "Admission Number", width: 18, value: (s) => s.admissionNumber },
    { header: "Student Name", width: 24, value: (s) => s.name },
    { header: "Class", width: 12, value: (s) => s.class?.name },
    { header: "Section", width: 10, value: (s) => s.section?.name },
    { header: "Parent Name", width: 24, value: (s) => s.parentName },
    { header: "Parent Phone", width: 16, value: (s) => s.parentPhone },
    { header: "Roll Number", width: 12, value: (s) => s.rollNumber },
    { header: "Date of Birth", width: 14, value: (s) => dmy(s.dateOfBirth) },
    { header: "Gender", width: 10, value: (s) => GENDER[s.gender] ?? s.gender },
    { header: "Blood Group", width: 12, value: (s) => s.bloodGroup },
    { header: "Parent Email", width: 24, value: (s) => s.parentEmail },
    { header: "Address", width: 32, value: (s) => s.address },
    { header: "City", width: 14, value: (s) => s.city },
    { header: "State", width: 14, value: (s) => s.state },
    { header: "Pincode", width: 10, value: (s) => s.pincode },
    { header: "APAAR ID", width: 16, value: (s) => s.apaarId },
    { header: "PAN Number", width: 14, value: (s) => s.panNumber },
    ...fields.map((f) => ({
      header: f.label,
      width: Math.min(Math.max(f.label.length + 4, 12), 36),
      value: (s: any) => formatFieldValue(f, s.extraFields?.[f.key]),
    })),
  ];
  sheet.columns = columns.map((c) => ({ header: c.header, width: c.width }));
  // Everything as text, so phone numbers and IDs keep their leading zeros.
  columns.forEach((_, i) => (sheet.getColumn(i + 1).numFmt = "@"));
  for (const s of students) {
    sheet.addRow(
      columns.map((c) => {
        const v = c.value(s);
        return v === null || v === undefined ? "" : String(v);
      }),
    );
  }
  const head = sheet.getRow(1);
  head.font = { bold: true };
  head.eachCell((cell) => (cell.fill = fillOf("FFF3F4F6")));
  return book;
}

export async function downloadStudentsExport(
  students: any[],
  fields: StudentFieldDef[],
) {
  const today = new Date().toISOString().slice(0, 10);
  await saveWorkbook(
    await buildStudentsExport(students, fields),
    `students-${today}.xlsx`,
  );
}
