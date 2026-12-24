import { describe, expect, it } from "vitest";
import { dollarsToCents, sumCents, formatCents } from "@/lib/accounting/money";
import { computePeriodTotals, toSignedCentsForKind } from "@/lib/accounting/calc";

describe("money helpers", () => {
  it("parses dollars to cents without float drift", () => {
    expect(dollarsToCents("12.34")).toBe(BigInt(1234));
    expect(dollarsToCents("$1,200.50")).toBe(BigInt(120050));
    expect(dollarsToCents("(25.00)")).toBe(-BigInt(2500));
    expect(dollarsToCents("")).toBeNull();
  });

  it("formats cents", () => {
    expect(formatCents(BigInt(1234))).toContain("12.34");
    expect(sumCents([BigInt(100), -BigInt(40), BigInt(10)])).toBe(BigInt(70));
  });
});

describe("P&L calculations", () => {
  it("computes NOI and net P&L with signed cents", () => {
    const totals = computePeriodTotals([
      { kind: "INCOME", name: "Rent", totalCents: BigInt(240000) },
      { kind: "OPERATING_EXPENSE", name: "Taxes", totalCents: -BigInt(30000) },
      { kind: "OPERATING_EXPENSE", name: "Insurance", totalCents: -BigInt(20000) },
      { kind: "OTHER_PNL_EXPENSE", name: "Mortgage interest", totalCents: -BigInt(50000) },
      { kind: "OTHER_PNL_EXPENSE", name: "Depreciation", totalCents: -BigInt(10000) },
      { kind: "NON_PNL_CASH", name: "Mortgage principal", totalCents: -BigInt(40000) },
    ]);
    expect(totals.income).toBe(BigInt(240000));
    expect(totals.noi).toBe(BigInt(190000));
    expect(totals.netPnl).toBe(BigInt(130000));
    // Cash flow excludes depreciation
    expect(totals.cashFlow).toBe(BigInt(100000));
  });

  it("signs expense inputs as outflows", () => {
    expect(toSignedCentsForKind("INCOME", "100")).toBe(BigInt(10000));
    expect(toSignedCentsForKind("OPERATING_EXPENSE", "100")).toBe(-BigInt(10000));
  });
});
