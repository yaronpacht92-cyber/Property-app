"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";
import { formatCents } from "@/lib/accounting/money";
import { DEFAULT_LEDGER_CATEGORIES } from "@/lib/accounting/defaults";

type Sheet = {
  totals: {
    income: string;
    operatingExpenses: string;
    noi: string;
    otherPnlExpenses: string;
    netPnl: string;
    cashFlow: string;
  };
  rows: Array<{
    category: { id: string; name: string; kind: string; propertyId: string | null };
    annualCents: string;
  }>;
};

type MetricColumn =
  | { type: "category"; key: string; label: string; kind: string; sortOrder: number }
  | { type: "summary"; key: keyof Sheet["totals"]; label: string; sortOrder: number };

const KIND_RANK: Record<string, number> = {
  INCOME: 1,
  OPERATING_EXPENSE: 2,
  OTHER_PNL_EXPENSE: 3,
  NON_PNL_CASH: 4,
};

const SUMMARY_COLUMNS: Array<Extract<MetricColumn, { type: "summary" }>> = [
  { type: "summary", key: "income", label: "Income (total)", sortOrder: 9000 },
  { type: "summary", key: "operatingExpenses", label: "Operating expenses (total)", sortOrder: 9010 },
  { type: "summary", key: "noi", label: "NOI", sortOrder: 9020 },
  { type: "summary", key: "otherPnlExpenses", label: "Other P&L (total)", sortOrder: 9030 },
  { type: "summary", key: "netPnl", label: "Net profit / loss", sortOrder: 9040 },
  { type: "summary", key: "cashFlow", label: "Cash flow", sortOrder: 9050 },
];

function categoryKey(kind: string, name: string) {
  return `${kind}::${name}`;
}

function defaultSortOrder(kind: string, name: string) {
  const match = DEFAULT_LEDGER_CATEGORIES.find((c) => c.kind === kind && c.name === name);
  return match?.sortOrder ?? 5000 + (KIND_RANK[kind] ?? 9) * 100;
}

function asCents(value: string | undefined): bigint {
  if (!value) return BigInt(0);
  try {
    return BigInt(value);
  } catch {
    return BigInt(0);
  }
}

export function PortfolioComparison({
  year,
  properties,
  worksheets,
  shared,
}: {
  year: number;
  properties: Array<{ id: string; nickname: string }>;
  worksheets: Array<{ propertyId: string; sheet: Sheet }>;
  shared: Sheet;
}) {
  const byId = useMemo(() => new Map(worksheets.map((w) => [w.propertyId, w.sheet])), [worksheets]);
  const topScrollRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);

  const metricColumns = useMemo(() => {
    const categoryMap = new Map<string, Extract<MetricColumn, { type: "category" }>>();
    const sheets = [...worksheets.map((w) => w.sheet), shared];
    for (const sheet of sheets) {
      for (const row of sheet.rows) {
        const key = categoryKey(row.category.kind, row.category.name);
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
    return [...categories, ...SUMMARY_COLUMNS];
  }, [worksheets, shared]);

  const propertyRows = useMemo(() => {
    return [
      ...properties.map((p) => ({
        id: p.id,
        label: p.nickname,
        href: `/financials?view=property&propertyId=${p.id}&year=${year}`,
        sheet: byId.get(p.id),
        isShared: false,
      })),
      {
        id: "shared",
        label: "Shared overhead",
        href: `/financials?view=shared&year=${year}`,
        sheet: shared,
        isShared: true,
      },
    ];
  }, [properties, byId, shared, year]);

  function valueFor(sheet: Sheet | undefined, column: MetricColumn): bigint {
    if (!sheet) return BigInt(0);
    if (column.type === "summary") return asCents(sheet.totals[column.key]);
    const row = sheet.rows.find(
      (r) => categoryKey(r.category.kind, r.category.name) === column.key,
    );
    return asCents(row?.annualCents);
  }

  const portfolioTotals = useMemo(() => {
    const totals: Record<string, bigint> = {};
    for (const col of metricColumns) {
      totals[col.key] = propertyRows.reduce((sum, row) => {
        const sheet = row.sheet;
        if (!sheet) return sum;
        if (col.type === "summary") return sum + asCents(sheet.totals[col.key]);
        const match = sheet.rows.find(
          (r) => categoryKey(r.category.kind, r.category.name) === col.key,
        );
        return sum + asCents(match?.annualCents);
      }, BigInt(0));
    }
    return totals;
  }, [metricColumns, propertyRows]);

  useEffect(() => {
    const top = topScrollRef.current;
    const main = mainScrollRef.current;
    if (!top || !main) return;

    const syncWidth = () => {
      const spacer = top.querySelector<HTMLElement>(".portfolio-grid__scroll-spacer");
      if (spacer) spacer.style.width = `${main.scrollWidth}px`;
    };
    syncWidth();
    const ro = new ResizeObserver(syncWidth);
    ro.observe(main);
    const table = main.querySelector("table");
    if (table) ro.observe(table);

    const onTop = () => {
      if (syncing.current) return;
      syncing.current = true;
      main.scrollLeft = top.scrollLeft;
      syncing.current = false;
    };
    const onMain = () => {
      if (syncing.current) return;
      syncing.current = true;
      top.scrollLeft = main.scrollLeft;
      syncing.current = false;
    };
    top.addEventListener("scroll", onTop, { passive: true });
    main.addEventListener("scroll", onMain, { passive: true });
    return () => {
      ro.disconnect();
      top.removeEventListener("scroll", onTop);
      main.removeEventListener("scroll", onMain);
    };
  }, [metricColumns.length, propertyRows.length]);

  return (
    <div className="min-w-0 space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">{year} portfolio comparison</h2>
        <p className="mt-1 text-[var(--muted-foreground)]">
          Properties down the left, financial metrics across the top. Scroll sideways to compare every
          category; property names and headers stay pinned.
        </p>
      </div>

      <div className="portfolio-grid" role="region" aria-label={`${year} portfolio comparison grid`}>
        <div
          ref={topScrollRef}
          className="portfolio-grid__scrollbar portfolio-grid__scrollbar--top"
          aria-hidden
          tabIndex={-1}
        >
          <div className="portfolio-grid__scroll-spacer" />
        </div>

        <div ref={mainScrollRef} className="portfolio-grid__viewport" tabIndex={0}>
          <table className="portfolio-grid__table">
            <thead>
              <tr>
                <th className="portfolio-grid__corner">Property</th>
                {metricColumns.map((col) => (
                  <th
                    key={col.key}
                    className={`portfolio-grid__metric ${
                      col.type === "summary" ? "portfolio-grid__metric--summary" : ""
                    }`}
                    title={col.label}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {propertyRows.map((row) => (
                <tr key={row.id} className={row.isShared ? "portfolio-grid__row--shared" : undefined}>
                  <th scope="row" className="portfolio-grid__property">
                    <Link href={row.href} className="hover:underline" title={row.label}>
                      {row.label}
                    </Link>
                  </th>
                  {metricColumns.map((col) => {
                    const amount = valueFor(row.sheet, col);
                    const display = formatCents(amount);
                    return (
                      <td
                        key={col.key}
                        className={`portfolio-grid__value ${
                          col.type === "summary" ? "portfolio-grid__value--summary" : ""
                        }`}
                        title={display}
                      >
                        <Link href={row.href} className="hover:underline">
                          {display}
                        </Link>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="portfolio-grid__row--total">
                <th scope="row" className="portfolio-grid__property portfolio-grid__property--total">
                  Portfolio total
                </th>
                {metricColumns.map((col) => {
                  const amount = portfolioTotals[col.key] ?? BigInt(0);
                  const display = formatCents(amount);
                  return (
                    <td
                      key={col.key}
                      className={`portfolio-grid__value portfolio-grid__value--total ${
                        col.type === "summary" ? "portfolio-grid__value--summary" : ""
                      }`}
                      title={display}
                    >
                      {display}
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-sm text-[var(--muted-foreground)]">
        Horizontal scrollbars appear above and below the grid. Click a property name or amount to open
        that property&apos;s worksheet. Shared overhead is tracked once and never auto-copied onto
        properties. Portfolio totals sum the property and shared rows using the same annual figures as
        each worksheet.
      </p>
    </div>
  );
}
