import { describe, expect, it } from "vitest";
import {
  dedupeCategoriesByNameKind,
  isHiddenWorksheetCategory,
  pickCanonicalCategory,
} from "@/lib/accounting/category-cleanup";

describe("worksheet category cleanup", () => {
  it("hides Imported (Quicken) categories", () => {
    expect(isHiddenWorksheetCategory("Imported (Quicken)")).toBe(true);
    expect(isHiddenWorksheetCategory("imported (quicken)")).toBe(true);
    expect(isHiddenWorksheetCategory("Pet fees")).toBe(false);
  });

  it("collapses duplicate Pet fees onto the org-wide system default", () => {
    const orgDefault = {
      id: "org",
      name: "Pet fees",
      kind: "INCOME",
      propertyId: null,
      isSystemDefault: true,
      createdAt: new Date("2026-01-01"),
    };
    const propDupes = [1, 2, 3].map((n) => ({
      id: `prop-${n}`,
      name: "Pet fees",
      kind: "INCOME",
      propertyId: `property-${n}`,
      isSystemDefault: false,
      createdAt: new Date(`2026-02-0${n}`),
    }));

    const { visible, duplicates } = dedupeCategoriesByNameKind([orgDefault, ...propDupes]);
    expect(visible).toHaveLength(1);
    expect(visible[0].id).toBe("org");
    expect(duplicates).toHaveLength(1);
    expect(duplicates[0].extras.map((e) => e.id)).toEqual(["prop-1", "prop-2", "prop-3"]);
  });

  it("picks the oldest org-wide category when no system default exists", () => {
    const older = {
      id: "a",
      name: "Custom fee",
      kind: "INCOME",
      propertyId: null,
      isSystemDefault: false,
      createdAt: new Date("2026-01-01"),
    };
    const newer = {
      id: "b",
      name: "Custom fee",
      kind: "INCOME",
      propertyId: null,
      isSystemDefault: false,
      createdAt: new Date("2026-03-01"),
    };
    expect(pickCanonicalCategory([newer, older]).id).toBe("a");
  });
});
