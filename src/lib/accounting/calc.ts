import type { LedgerCategoryKind } from "@prisma/client";
import type { Cents } from "@/lib/accounting/money";
import { dollarsToCents, sumCents } from "@/lib/accounting/money";

export type MonthKey = `${number}-${string}`; // YYYY-MM

export function monthKey(year: number, month: number): MonthKey {
  return `${year}-${String(month).padStart(2, "0")}` as MonthKey;
}

export type CategoryMonthCell = {
  categoryId: string;
  kind: LedgerCategoryKind;
  name: string;
  propertyId: string | null;
  /** Sum of non-voided transaction splits. */
  transactionCents: Cents;
  /** Worksheet adjustment (difference to reach desired total). */
  adjustmentCents: Cents;
  /** transaction + adjustment. null display when both empty/zero-with-no-data handled by UI. */
  totalCents: Cents;
  hasTransactions: boolean;
  hasAdjustment: boolean;
};

export type PeriodTotals = {
  income: Cents;
  operatingExpenses: Cents;
  noi: Cents;
  otherPnlExpenses: Cents;
  netPnl: Cents;
  cashFlow: Cents;
  principalAndCapex: Cents;
  ownerAndTransfers: Cents;
};

/**
 * Cash-basis management reporting:
 * - Income: INCOME totals (signed +)
 * - Operating expenses: OPERATING_EXPENSE (stored −; report as outflow)
 * - NOI = income + operatingExpenses (since expenses are negative)
 * - Other P&L (interest, depreciation): OTHER_PNL_EXPENSE (−)
 * - Net P&L = NOI + otherPnl
 * - Cash flow = all kinds except depreciation (OTHER_PNL named Depreciation excluded)
 */
export function computePeriodTotals(
  cells: Array<{ kind: LedgerCategoryKind; name: string; totalCents: Cents }>,
): PeriodTotals {
  const income = sumCents(cells.filter((c) => c.kind === "INCOME").map((c) => c.totalCents));
  const operatingExpenses = sumCents(
    cells.filter((c) => c.kind === "OPERATING_EXPENSE").map((c) => c.totalCents),
  );
  const noi = income + operatingExpenses;
  const otherPnlExpenses = sumCents(
    cells.filter((c) => c.kind === "OTHER_PNL_EXPENSE").map((c) => c.totalCents),
  );
  const netPnl = noi + otherPnlExpenses;

  const cashCells = cells.filter(
    (c) => !(c.kind === "OTHER_PNL_EXPENSE" && /depreciation/i.test(c.name)),
  );
  const cashFlow = sumCents(cashCells.map((c) => c.totalCents));

  const principalAndCapex = sumCents(
    cells
      .filter(
        (c) =>
          c.kind === "NON_PNL_CASH" &&
          (/principal/i.test(c.name) || /capital/i.test(c.name)),
      )
      .map((c) => c.totalCents),
  );
  const ownerAndTransfers = sumCents(
    cells
      .filter(
        (c) =>
          c.kind === "NON_PNL_CASH" &&
          !/principal/i.test(c.name) &&
          !/capital/i.test(c.name),
      )
      .map((c) => c.totalCents),
  );

  return {
    income,
    operatingExpenses,
    noi,
    otherPnlExpenses,
    netPnl,
    cashFlow,
    principalAndCapex,
    ownerAndTransfers,
  };
}

/** Normalize UI-entered expense dollars to signed ledger cents. */
export function toSignedCentsForKind(kind: LedgerCategoryKind, enteredDollars: string): Cents | null {
  const cents = dollarsToCents(enteredDollars);
  if (cents === null) return null;
  const abs = cents < BigInt(0) ? -cents : cents;
  if (kind === "INCOME") return abs;
  // Outflows stored negative
  return -abs;
}
