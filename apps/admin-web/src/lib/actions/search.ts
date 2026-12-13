"use server";

import { Prisma, prisma } from "@schoolos/db";
import { can } from "@schoolos/types";
import { formatCurrency } from "@schoolos/utils";
import { getSchoolAccess, isError } from "@/lib/auth-guard";

/**
 * The search box (⌘K): students, teachers, staff and receipts at the
 * person's own school, limited to what their permissions let them see.
 *
 * Names match with typos ("Prianka" finds Priyanka, "Shrma" finds Sharma)
 * through pg_trgm, and results come best first: an exact match, then a name
 * or number starting with the words typed, then one containing them, then
 * one spelled a little differently.
 */

export type SearchHitKind = "student" | "teacher" | "staff" | "receipt";

export interface SearchHit {
  kind: SearchHitKind;
  id: string;
  title: string;
  detail: string;
  /** Where choosing it goes. Receipts have none: they open in place. */
  href?: string;
  receiptNo?: string;
}

const PER_KIND = 5;
const MAX_QUERY = 64;
/**
 * How close a misspelt name must be, from 0 to 1. At 0.4 "Shrma" (0.44)
 * finds Sharma and "Prianka" (0.55) finds Priyanka, while "Sing" (0.2) doesn't
 * bring up every Simran.
 */
const TYPO_THRESHOLD = "0.4";

/** For LIKE: the query's own % and _ are letters, not wildcards. */
const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

type Ranked = { tier: number; score: number };

/**
 * Where a name stands: 0 exact, 1 a word in it starts with the query,
 * 2 contains it, 3 only spelled alike. The SELECT and the WHERE share it.
 */
function nameTier(column: Prisma.Sql, q: string) {
  const prefix = `${escapeLike(q)}%`;
  const wordPrefix = `% ${escapeLike(q)}%`;
  const contains = `%${escapeLike(q)}%`;
  return {
    exact: Prisma.sql`lower(${column}) = lower(${q})`,
    prefix: Prisma.sql`(${column} ILIKE ${prefix} OR ${column} ILIKE ${wordPrefix})`,
    contains: Prisma.sql`${column} ILIKE ${contains}`,
    // The operator, not the function, so the trigram index can be used.
    fuzzy: Prisma.sql`${q} <<% ${column}`,
    score: Prisma.sql`strict_word_similarity(${q}, ${column})`,
  };
}

/** The digits of a phone-like query: "98765 43210" or "+91-98765…". */
function phoneDigits(q: string) {
  if (!/^[\d\s+()-]+$/.test(q)) return null;
  const digits = q.replace(/\D/g, "");
  return digits.length >= 4 ? digits : null;
}

const digitsOf = (column: Prisma.Sql) =>
  Prisma.sql`regexp_replace(${column}, '[^0-9]', '', 'g')`;

/** A phone number matches when its digits contain the query's. */
function phoneMatch(column: Prisma.Sql, digits: string | null) {
  if (!digits) return { exact: Prisma.sql`false`, contains: Prisma.sql`false` };
  // The last ten digits, so +91 or a leading 0 doesn't matter.
  const tail = digits.slice(-10);
  return {
    exact: Prisma.sql`(${digits.length >= 10} AND right(${digitsOf(column)}, 10) = ${tail})`,
    contains: Prisma.sql`${digitsOf(column)} LIKE ${`%${digits}%`}`,
  };
}

export async function searchSchool(
  query: unknown,
): Promise<{ hits: SearchHit[] } | { error: string }> {
  const access = await getSchoolAccess();
  if (isError(access)) return access;
  if (typeof query !== "string") return { hits: [] };
  const q = query.trim().replace(/\s+/g, " ").slice(0, MAX_QUERY);
  if (q.length < 2) return { hits: [] };

  const { schoolId, permissions } = access;
  const seeStudents = can(permissions, "students");
  const openStudents = can(permissions, "students", "manage");
  const seeStaff = can(permissions, "staff");
  const openTeachers = can(permissions, "staff", "manage");
  const seeReceipts = can(permissions, "fees");
  const digits = phoneDigits(q);
  const contains = `%${escapeLike(q)}%`;
  const prefix = `${escapeLike(q)}%`;

  type StudentRow = Ranked & {
    id: string;
    name: string;
    admissionNumber: string;
    rollNumber: string;
    parentName: string;
    className: string;
    sectionName: string;
  };
  type PersonRow = Ranked & {
    id: string;
    name: string;
    role: string | null;
  };
  type ReceiptRow = {
    id: string;
    receiptNo: string;
    amount: Prisma.Decimal;
    date: Date;
    status: string;
    studentName: string;
  };

  const studentName = nameTier(Prisma.sql`s."name"`, q);
  const admission = Prisma.sql`s."admissionNumber"`;
  const parentPhone = phoneMatch(Prisma.sql`s."parentPhone"`, digits);
  const students = Prisma.sql`
    SELECT s."id", s."name", s."admissionNumber", s."rollNumber", s."parentName",
      c."name" AS "className", sec."name" AS "sectionName",
      CASE
        WHEN ${studentName.exact} OR lower(${admission}) = lower(${q}) OR ${parentPhone.exact} THEN 0
        WHEN ${studentName.prefix} OR ${admission} ILIKE ${prefix} THEN 1
        WHEN ${studentName.contains} OR ${admission} ILIKE ${contains}
          OR lower(s."rollNumber") = lower(${q}) OR ${parentPhone.contains} THEN 2
        ELSE 3
      END AS "tier",
      ${studentName.score} AS "score"
    FROM "students" s
    JOIN "classes" c ON c."id" = s."classId"
    JOIN "sections" sec ON sec."id" = s."sectionId"
    WHERE s."schoolId" = ${schoolId} AND s."isActive"
      AND (${studentName.contains} OR ${studentName.fuzzy}
        OR ${admission} ILIKE ${contains}
        OR lower(s."rollNumber") = lower(${q})
        OR ${parentPhone.contains})
    ORDER BY "tier", "score" DESC, s."name"
    LIMIT ${PER_KIND}`;

  const teacherName = nameTier(Prisma.sql`t."name"`, q);
  const teacherPhone = phoneMatch(Prisma.sql`coalesce(t."phone", '')`, digits);
  const teachers = Prisma.sql`
    SELECT t."id", t."name", t."subject" AS "role",
      CASE
        WHEN ${teacherName.exact} OR lower(t."email") = lower(${q}) OR ${teacherPhone.exact} THEN 0
        WHEN ${teacherName.prefix} OR t."email" ILIKE ${prefix} THEN 1
        WHEN ${teacherName.contains} OR ${teacherPhone.contains} THEN 2
        ELSE 3
      END AS "tier",
      ${teacherName.score} AS "score"
    FROM "teachers" t
    WHERE t."schoolId" = ${schoolId} AND t."isActive"
      AND (${teacherName.contains} OR ${teacherName.fuzzy}
        OR t."email" ILIKE ${prefix} OR ${teacherPhone.contains})
    ORDER BY "tier", "score" DESC, t."name"
    LIMIT ${PER_KIND}`;

  const staffName = nameTier(Prisma.sql`m."name"`, q);
  const staffPhone = phoneMatch(Prisma.sql`m."phone"`, digits);
  const staff = Prisma.sql`
    SELECT m."id", m."name", m."occupation" AS "role",
      CASE
        WHEN ${staffName.exact} OR ${staffPhone.exact} THEN 0
        WHEN ${staffName.prefix} THEN 1
        WHEN ${staffName.contains} OR ${staffPhone.contains} THEN 2
        ELSE 3
      END AS "tier",
      ${staffName.score} AS "score"
    FROM "staff" m
    WHERE m."schoolId" = ${schoolId} AND m."isActive"
      AND (${staffName.contains} OR ${staffName.fuzzy} OR ${staffPhone.contains})
    ORDER BY "tier", "score" DESC, m."name"
    LIMIT ${PER_KIND}`;

  const receipts = Prisma.sql`
    SELECT p."id", p."receiptNo", p."amount", p."date", p."status",
      s."name" AS "studentName"
    FROM "payment_transactions" p
    JOIN "students" s ON s."id" = p."studentId" AND s."schoolId" = p."schoolId"
    WHERE p."schoolId" = ${schoolId} AND p."receiptNo" ILIKE ${contains}
    ORDER BY lower(p."receiptNo") = lower(${q}) DESC, p."date" DESC
    LIMIT ${PER_KIND}`;

  const queries: Prisma.Sql[] = [];
  if (seeStudents) queries.push(students);
  if (seeStaff) queries.push(teachers, staff);
  if (seeReceipts) queries.push(receipts);
  if (queries.length === 0) return { hits: [] };

  // The threshold holds for this transaction only, so the "<<%" operator
  // (which the index understands) uses it.
  const [, ...rows] = await prisma.$transaction([
    prisma.$queryRaw`SELECT set_config('pg_trgm.strict_word_similarity_threshold', ${TYPO_THRESHOLD}, true)`,
    ...queries.map((sql) => prisma.$queryRaw<unknown[]>(sql)),
  ]);
  const take = <T>() => (rows.shift() ?? []) as T[];

  const hits: SearchHit[] = [];
  if (seeStudents) {
    for (const s of take<StudentRow>()) {
      const where = new URLSearchParams({ q: s.admissionNumber });
      if (openStudents) where.set("student", s.id);
      hits.push({
        kind: "student",
        id: s.id,
        title: s.name,
        detail: [
          `${s.className} ${s.sectionName}`,
          `Adm. ${s.admissionNumber}`,
          s.rollNumber && `Roll ${s.rollNumber}`,
          digits && s.parentName && `Parent: ${s.parentName}`,
        ]
          .filter(Boolean)
          .join(" · "),
        href: `/students?${where}`,
      });
    }
  }
  if (seeStaff) {
    for (const t of take<PersonRow>()) {
      hits.push({
        kind: "teacher",
        id: t.id,
        title: t.name,
        detail: t.role ? `Teacher · ${t.role}` : "Teacher",
        href: openTeachers
          ? `/teachers/${t.id}`
          : `/teachers?${new URLSearchParams({ q: t.name })}`,
      });
    }
    for (const m of take<PersonRow>()) {
      hits.push({
        kind: "staff",
        id: m.id,
        title: m.name,
        detail: m.role || "Staff",
        href: `/teachers?${new URLSearchParams({ tab: "staff", q: m.name })}`,
      });
    }
  }
  if (seeReceipts) {
    for (const r of take<ReceiptRow>()) {
      hits.push({
        kind: "receipt",
        id: r.id,
        title: `Receipt ${r.receiptNo}`,
        detail: [
          formatCurrency(Number(r.amount)),
          r.studentName,
          r.date.toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
            timeZone: "Asia/Kolkata",
          }),
          r.status !== "SUCCESS" && r.status.toLowerCase(),
        ]
          .filter(Boolean)
          .join(" · "),
        receiptNo: r.receiptNo,
      });
    }
  }
  return { hits };
}
