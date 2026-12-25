import { describe, expect, it } from "vitest";
import {
  annualCentsToMonthly,
  buildProfileLedgerLines,
  isManualNote,
  isProfileNote,
  profileNote,
  signedMonthlyCentsForLine,
  MANUAL_NOTE,
} from "@/lib/accounting/property-profile-sync";

describe("property profile → ledger mapping", () => {
  it("maps monthly rent and expenses with correct signs", () => {
    const lines = buildProfileLedgerLines({
      monthlyRent: "970",
      monthlyManagementFee: "97",
      otherMonthlyExpenses: "50",
    });
    expect(lines.map((l) => l.categoryName)).toEqual([
      "Rental income",
      "Property management fees",
      "Other operating expenses",
    ]);
    const byKey = Object.fromEntries(lines.map((l) => [l.profileKey, l]));
    expect(signedMonthlyCentsForLine(byKey.monthlyRent)[0]).toBe(BigInt(97000));
    expect(signedMonthlyCentsForLine(byKey.monthlyManagementFee)[0]).toBe(-BigInt(9700));
    expect(signedMonthlyCentsForLine(byKey.otherMonthlyExpenses)[0]).toBe(-BigInt(5000));
  });

  it("spreads annual tax and insurance across 12 months", () => {
    const lines = buildProfileLedgerLines({
      annualTax: "1200",
      annualInsurancePremium: "600",
    });
    const tax = lines.find((l) => l.profileKey === "annualTax")!;
    const months = signedMonthlyCentsForLine(tax);
    expect(months).toHaveLength(12);
    expect(months.reduce((s, c) => s + c, BigInt(0))).toBe(-BigInt(120000));
    expect(months[0]).toBe(-BigInt(10000));

    const insurance = lines.find((l) => l.profileKey === "insurancePremium")!;
    const insMonths = signedMonthlyCentsForLine(insurance);
    expect(insMonths.reduce((s, c) => s + c, BigInt(0))).toBe(-BigInt(60000));
  });

  it("includes additional income and mortgage payment", () => {
    const lines = buildProfileLedgerLines({
      additionalIncome: [{ name: "Pet fees", monthlyAmount: "25" }],
      mortgageMonthlyPayment: "1100",
    });
    expect(lines.some((l) => l.categoryName === "Pet fees")).toBe(true);
    expect(lines.some((l) => l.profileKey === "mortgageMonthlyPayment")).toBe(true);
    const mortgage = lines.find((l) => l.profileKey === "mortgageMonthlyPayment")!;
    expect(signedMonthlyCentsForLine(mortgage)[3]).toBe(-BigInt(110000));
  });

  it("puts annual remainder in December", () => {
    const months = annualCentsToMonthly(BigInt(100));
    expect(months.slice(0, 11).every((c) => c === BigInt(8))).toBe(true);
    expect(months[11]).toBe(BigInt(12)); // 100 - 8*11
    expect(months.reduce((s, c) => s + c, BigInt(0))).toBe(BigInt(100));
  });

  it("detects profile vs manual notes", () => {
    expect(isProfileNote(profileNote("monthlyRent"))).toBe(true);
    expect(isManualNote(MANUAL_NOTE)).toBe(true);
    expect(isProfileNote(MANUAL_NOTE)).toBe(false);
  });
});
