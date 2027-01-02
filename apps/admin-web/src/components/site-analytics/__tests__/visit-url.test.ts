import { describe, expect, it } from "vitest";
import { visitUrl } from "../visit-url";

const SITE = "https://www.koraschools.in";

describe("visitUrl", () => {
  it("drops the query and hash, which can carry personal details", () => {
    expect(visitUrl(`${SITE}/register?email=a%40b.com#step`)).toBe(
      `${SITE}/register`,
    );
  });

  it("counts a shared home page link under where it was shared", () => {
    expect(visitUrl(`${SITE}/?from=Leaflet`)).toBe(`${SITE}/from/leaflet`);
  });

  it("ignores a source that isn't a plain label", () => {
    for (const from of ["", "a@b.com", "../login", "x".repeat(31)]) {
      expect(visitUrl(`${SITE}/?from=${encodeURIComponent(from)}`)).toBe(
        `${SITE}/`,
      );
    }
  });

  it("reads the source on the home page only", () => {
    expect(visitUrl(`${SITE}/privacy?from=leaflet`)).toBe(`${SITE}/privacy`);
  });
});
