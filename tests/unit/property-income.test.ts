import { describe, expect, it } from "vitest";
import {
  ADDITIONAL_INCOME_PRESETS,
  parseAdditionalIncomeJson,
} from "@/lib/accounting/property-income";

describe("property additional income", () => {
  it("exposes starter presets excluding rent", () => {
    expect(ADDITIONAL_INCOME_PRESETS.map((p) => p.name)).toEqual([
      "Pet fees",
      "Late fees",
      "Tenant reimbursements",
    ]);
  });

  it("parses filled rows and drops blanks", () => {
    expect(
      parseAdditionalIncomeJson(
        JSON.stringify([
          { name: "Pet fees", monthlyAmount: "50" },
          { name: "  ", monthlyAmount: "10" },
          { name: "Late fees", monthlyAmount: "" },
          { name: "Parking", monthlyAmount: "75.5" },
        ]),
      ),
    ).toEqual([
      { name: "Pet fees", monthlyAmount: "50" },
      { name: "Parking", monthlyAmount: "75.5" },
    ]);
  });

  it("returns empty for invalid JSON", () => {
    expect(parseAdditionalIncomeJson(undefined)).toEqual([]);
    expect(parseAdditionalIncomeJson("not-json")).toEqual([]);
    expect(parseAdditionalIncomeJson("{}")).toEqual([]);
  });
});
