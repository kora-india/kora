import { describe, it, expect } from "vitest";
import { NO_ACCESS, ROLE_DEFAULT_PERMISSIONS, UserRole } from "@schoolos/types";
import { matchPages, pagesFor } from "../search-pages";

const labels = (pages: { label: string }[]) => pages.map((p) => p.label);

describe("pages the search box offers", () => {
  it("are the ones each person can open", () => {
    const admin = labels(pagesFor(UserRole.SCHOOL_ADMIN));
    expect(admin).toEqual(
      expect.arrayContaining(["Fee Plan", "Team & Access", "Student Fields"]),
    );

    const accountant = labels(
      pagesFor(
        UserRole.ACCOUNTANT,
        ROLE_DEFAULT_PERMISSIONS[UserRole.ACCOUNTANT],
      ),
    );
    expect(accountant).toEqual(
      expect.arrayContaining(["Collect fees", "Fee Plan", "Ledger", "Account"]),
    );
    expect(accountant).not.toContain("Team & Access");
    expect(accountant).not.toContain("Teachers");
    expect(accountant).not.toContain("Attendance");

    const teacher = labels(
      pagesFor(UserRole.TEACHER, ROLE_DEFAULT_PERMISSIONS[UserRole.TEACHER]),
    );
    expect(teacher).toEqual(
      expect.arrayContaining(["Attendance", "Exams & Results", "Students"]),
    );
    expect(teacher).not.toContain("Fee Plan");

    // With nothing opened to them, only their own pages.
    expect(labels(pagesFor(UserRole.TEACHER, NO_ACCESS))).toEqual([
      "Dashboard",
      "School Profile",
      "Account",
    ]);
  });

  it("are the platform's for the super admin", () => {
    const pages = labels(pagesFor(UserRole.SUPER_ADMIN));
    expect(pages).toContain("Schools");
    expect(pages).not.toContain("Students");
  });

  it("match by name first, then by the words people use", () => {
    const all = pagesFor(UserRole.SCHOOL_ADMIN);
    const feePlan = matchPages("fee plan", all);
    expect(feePlan.pages[0].label).toBe("Fee Plan");
    expect(feePlan.named).toBe(true);

    expect(labels(matchPages("team", all).pages)[0]).toBe("Team & Access");
    expect(labels(matchPages("homework", all).pages)).toEqual(["Assignments"]);
    const password = matchPages("password", all);
    expect(labels(password.pages)).toEqual(["Account"]);
    expect(password.named).toBe(false);
    expect(matchPages("zzz", all).pages).toEqual([]);
  });
});
