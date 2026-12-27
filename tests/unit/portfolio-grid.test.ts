import { describe, expect, it } from "vitest";
import {
  buildPortfolioMetricColumns,
  formatPortfolioRatio,
  ratioFromTotals,
  sumPortfolioMetricCents,
  sumPortfolioSheetTotals,
  type PortfolioSheet,
} from "@/lib/accounting/portfolio-grid";

function sheet(partial: {
  income: number;
  opex: number;
  noi?: number;
  rent?: number;
}): PortfolioSheet {
  const income = BigInt(partial.income);
  const operatingExpenses = BigInt(partial.opex);
  const noi = partial.noi != null ? BigInt(partial.noi) : income + operatingExpenses;
  return {
    totals: {
      income,
      operatingExpenses,
      noi,
      otherPnlExpenses: BigInt(0),
      netPnl: noi,
      cashFlow: noi,
    },
    rows: [
      {
        category: { name: "Rental income", kind: "INCOME" },
        annualCents: BigInt(partial.rent ?? partial.income),
      },
      {
        category: { name: "Property taxes", kind: "OPERATING_EXPENSE" },
        annualCents: BigInt(partial.opex),
      },
    ],
  };
}

describe("portfolio grid aggregation", () => {
  it("sums dollar metrics across properties and shared overhead", () => {
    const a = sheet({ income: 100_00, opex: -20_00, rent: 100_00 });
    const b = sheet({ income: 50_00, opex: -10_00, rent: 50_00 });
    const shared = sheet({ income: 0, opex: -5_00, rent: 0 });
    const totals = sumPortfolioSheetTotals([a, b, shared]);
    expect(totals.income).toBe(BigInt(150_00));
    expect(totals.operatingExpenses).toBe(BigInt(-35_00));
    expect(totals.noi).toBe(BigInt(115_00));

    const columns = buildPortfolioMetricColumns([a, b, shared]);
    const rentCol = columns.find((c) => c.type === "category" && c.label === "Rental income");
    expect(rentCol?.type).toBe("category");
    if (rentCol?.type !== "category") throw new Error("missing rent column");
    expect(sumPortfolioMetricCents([a, b, shared], rentCol)).toBe(BigInt(150_00));
  });

  it("computes portfolio ratios from combined dollars, not averaged percents", () => {
    // Property A: 50% expense ratio on $200. Property B: 0% on $100.
    // Averaging percents would wrongly suggest ~25%; combined is 100/300 = 33.3%.
    const a = sheet({ income: 200_00, opex: -100_00 });
    const b = sheet({ income: 100_00, opex: 0 });
    const combined = sumPortfolioSheetTotals([a, b]);
    expect(ratioFromTotals(a.totals, "expenseRatio")).toBeCloseTo(50, 5);
    expect(ratioFromTotals(b.totals, "expenseRatio")).toBeCloseTo(0, 5);
    expect(ratioFromTotals(combined, "expenseRatio")).toBeCloseTo(33.333, 2);
    expect(ratioFromTotals(combined, "noiMargin")).toBeCloseTo(66.666, 2);
    expect(formatPortfolioRatio(ratioFromTotals(combined, "expenseRatio"))).toBe("33.3%");
  });

  it("seeds default category columns even when sheets are empty", () => {
    const columns = buildPortfolioMetricColumns([]);
    const labels = columns.filter((c) => c.type === "category").map((c) => c.label);
    expect(labels).toContain("Rental income");
    expect(labels).toContain("Property management fees");
    expect(labels).toContain("Property taxes");
    expect(columns.some((c) => c.type === "ratio" && c.key === "expenseRatio")).toBe(true);
  });
});
