import { DEFAULT_LEDGER_CATEGORIES } from "@/lib/accounting/defaults";

export type PortfolioSheetTotals = {
  income: bigint;
  operatingExpenses: bigint;
  noi: bigint;
  otherPnlExpenses: bigint;
  netPnl: bigint;
  cashFlow: bigint;
};

export type PortfolioSheetRow = {
  category: { name: string; kind: string };
  annualCents: bigint;
};

export type PortfolioSheet = {
  totals: PortfolioSheetTotals;
  rows: PortfolioSheetRow[];
};

export type PortfolioMetricColumn =
  | { type: "category"; key: string; label: string; kind: string; sortOrder: number }
  | { type: "summary"; key: keyof PortfolioSheetTotals; label: string; sortOrder: number }
  | { type: "ratio"; key: "expenseRatio" | "noiMargin"; label: string; sortOrder: number };

const KIND_RANK: Record<string, number> = {
  INCOME: 1,
  OPERATING_EXPENSE: 2,
  OTHER_PNL_EXPENSE: 3,
  NON_PNL_CASH: 4,
};

export const PORTFOLIO_SUMMARY_COLUMNS: Array<Extract<PortfolioMetricColumn, { type: "summary" }>> = [
  { type: "summary", key: "income", label: "Income (total)", sortOrder: 9000 },
  { type: "summary", key: "operatingExpenses", label: "Operating expenses (total)", sortOrder: 9010 },
  { type: "summary", key: "noi", label: "NOI", sortOrder: 9020 },
  { type: "summary", key: "otherPnlExpenses", label: "Other P&L (total)", sortOrder: 9030 },
  { type: "summary", key: "netPnl", label: "Net profit / loss", sortOrder: 9040 },
  { type: "summary", key: "cashFlow", label: "Cash flow", sortOrder: 9050 },
];

/** Ratios are derived from dollar totals — never by summing property percentages. */
export const PORTFOLIO_RATIO_COLUMNS: Array<Extract<PortfolioMetricColumn, { type: "ratio" }>> = [
  { type: "ratio", key: "expenseRatio", label: "OpEx / income %", sortOrder: 9060 },
  { type: "ratio", key: "noiMargin", label: "NOI margin %", sortOrder: 9070 },
];

export function portfolioCategoryKey(kind: string, name: string) {
  return `${kind}::${name}`;
}

function defaultSortOrder(kind: string, name: string) {
  const match = DEFAULT_LEDGER_CATEGORIES.find((c) => c.kind === kind && c.name === name);
  return match?.sortOrder ?? 5000 + (KIND_RANK[kind] ?? 9) * 100;
}

/** Always seed starter categories so empty properties still show full metric columns. */
export function buildPortfolioMetricColumns(sheets: PortfolioSheet[]): PortfolioMetricColumn[] {
  const categoryMap = new Map<string, Extract<PortfolioMetricColumn, { type: "category" }>>();

  for (const preset of DEFAULT_LEDGER_CATEGORIES) {
    const key = portfolioCategoryKey(preset.kind, preset.name);
    categoryMap.set(key, {
      type: "category",
      key,
      label: preset.name,
      kind: preset.kind,
      sortOrder: preset.sortOrder,
    });
  }

  for (const sheet of sheets) {
    for (const row of sheet.rows) {
      const key = portfolioCategoryKey(row.category.kind, row.category.name);
      if (!categoryMap.has(key)) {
        categoryMap.set(key, {
          type: "category",
          key,
          label: row.category.name,
          kind: row.category.kind,
          sortOrder: defaultSortOrder(row.category.kind, row.category.name),
        });
      }
    }
  }

  const categories = [...categoryMap.values()].sort((a, b) => {
    const kindDiff = (KIND_RANK[a.kind] ?? 99) - (KIND_RANK[b.kind] ?? 99);
    if (kindDiff !== 0) return kindDiff;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.label.localeCompare(b.label);
  });

  return [...categories, ...PORTFOLIO_SUMMARY_COLUMNS, ...PORTFOLIO_RATIO_COLUMNS];
}

export function sheetCategoryCents(sheet: PortfolioSheet | undefined, kind: string, name: string): bigint {
  if (!sheet) return BigInt(0);
  const row = sheet.rows.find(
    (r) => portfolioCategoryKey(r.category.kind, r.category.name) === portfolioCategoryKey(kind, name),
  );
  return row?.annualCents ?? BigInt(0);
}

export function sheetMetricCents(
  sheet: PortfolioSheet | undefined,
  column: Extract<PortfolioMetricColumn, { type: "category" | "summary" }>,
): bigint {
  if (!sheet) return BigInt(0);
  if (column.type === "summary") return sheet.totals[column.key] ?? BigInt(0);
  return sheetCategoryCents(sheet, column.kind, column.label);
}

/**
 * Portfolio dollar totals = sum of every included sheet (properties + shared).
 * Ratio columns are not summed here — use ratioFromTotals on the result.
 */
export function sumPortfolioMetricCents(
  sheets: Array<PortfolioSheet | undefined>,
  column: Extract<PortfolioMetricColumn, { type: "category" | "summary" }>,
): bigint {
  return sheets.reduce((sum, sheet) => sum + sheetMetricCents(sheet, column), BigInt(0));
}

export function sumPortfolioSheetTotals(sheets: Array<PortfolioSheet | undefined>): PortfolioSheetTotals {
  const empty: PortfolioSheetTotals = {
    income: BigInt(0),
    operatingExpenses: BigInt(0),
    noi: BigInt(0),
    otherPnlExpenses: BigInt(0),
    netPnl: BigInt(0),
    cashFlow: BigInt(0),
  };
  return sheets.reduce<PortfolioSheetTotals>((acc, sheet) => {
    if (!sheet) return acc;
    return {
      income: acc.income + sheet.totals.income,
      operatingExpenses: acc.operatingExpenses + sheet.totals.operatingExpenses,
      noi: acc.noi + sheet.totals.noi,
      otherPnlExpenses: acc.otherPnlExpenses + sheet.totals.otherPnlExpenses,
      netPnl: acc.netPnl + sheet.totals.netPnl,
      cashFlow: acc.cashFlow + sheet.totals.cashFlow,
    };
  }, empty);
}

/** Basis-points style percent × 100 (e.g. 12.5% → 1250) for stable bigint math; null when undefined. */
export function ratioFromTotals(
  totals: PortfolioSheetTotals,
  key: "expenseRatio" | "noiMargin",
): number | null {
  if (totals.income === BigInt(0)) return null;
  const income = Number(totals.income);
  if (!Number.isFinite(income) || income === 0) return null;
  if (key === "expenseRatio") {
    // operatingExpenses are stored negative; ratio uses absolute outflow over income.
    const opex = Math.abs(Number(totals.operatingExpenses));
    return (opex / income) * 100;
  }
  return (Number(totals.noi) / income) * 100;
}

export function formatPortfolioRatio(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}%`;
}
