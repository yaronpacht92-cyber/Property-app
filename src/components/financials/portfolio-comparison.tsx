"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";
import { formatCents } from "@/lib/accounting/money";
import {
  buildPortfolioMetricColumns,
  formatPortfolioRatio,
  portfolioCategoryKey,
  ratioFromTotals,
  sheetMetricCents,
  sumPortfolioMetricCents,
  sumPortfolioSheetTotals,
  type PortfolioMetricColumn,
  type PortfolioSheet,
} from "@/lib/accounting/portfolio-grid";

type SheetWire = {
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

function asCents(value: string | undefined): bigint {
  if (!value) return BigInt(0);
  try {
    return BigInt(value);
  } catch {
    return BigInt(0);
  }
}

function toSheet(wire: SheetWire | undefined): PortfolioSheet | undefined {
  if (!wire) return undefined;
  return {
    totals: {
      income: asCents(wire.totals.income),
      operatingExpenses: asCents(wire.totals.operatingExpenses),
      noi: asCents(wire.totals.noi),
      otherPnlExpenses: asCents(wire.totals.otherPnlExpenses),
      netPnl: asCents(wire.totals.netPnl),
      cashFlow: asCents(wire.totals.cashFlow),
    },
    rows: wire.rows.map((row) => ({
      category: { name: row.category.name, kind: row.category.kind },
      annualCents: asCents(row.annualCents),
    })),
  };
}

function displayForColumn(sheet: PortfolioSheet | undefined, column: PortfolioMetricColumn): string {
  if (column.type === "ratio") {
    const totals = sheet?.totals ?? {
      income: BigInt(0),
      operatingExpenses: BigInt(0),
      noi: BigInt(0),
      otherPnlExpenses: BigInt(0),
      netPnl: BigInt(0),
      cashFlow: BigInt(0),
    };
    return formatPortfolioRatio(ratioFromTotals(totals, column.key));
  }
  return formatCents(sheetMetricCents(sheet, column));
}

export function PortfolioComparison({
  year,
  properties,
  worksheets,
  shared,
}: {
  year: number;
  properties: Array<{ id: string; nickname: string }>;
  worksheets: Array<{ propertyId: string; sheet: SheetWire }>;
  shared: SheetWire;
}) {
  const byId = useMemo(() => new Map(worksheets.map((w) => [w.propertyId, toSheet(w.sheet)!])), [worksheets]);
  const sharedSheet = useMemo(() => toSheet(shared)!, [shared]);
  const topScrollRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);

  const metricColumns = useMemo(() => {
    const sheets = [...worksheets.map((w) => toSheet(w.sheet)!), sharedSheet];
    return buildPortfolioMetricColumns(sheets);
  }, [worksheets, sharedSheet]);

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
        sheet: sharedSheet,
        isShared: true,
      },
    ];
  }, [properties, byId, sharedSheet, year]);

  const portfolioTotalsSheet = useMemo(() => {
    const sheets = propertyRows.map((row) => row.sheet);
    const totals = sumPortfolioSheetTotals(sheets);
    const categoryMap = new Map<string, { category: { name: string; kind: string }; annualCents: bigint }>();
    for (const col of metricColumns) {
      if (col.type !== "category") continue;
      categoryMap.set(col.key, {
        category: { name: col.label, kind: col.kind },
        annualCents: sumPortfolioMetricCents(sheets, col),
      });
    }
    return {
      totals,
      rows: [...categoryMap.values()],
    } satisfies PortfolioSheet;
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
          All {properties.length} propert{properties.length === 1 ? "y" : "ies"} in this view are listed
          below (including blank financials). Scroll the page to see every row; scroll sideways for more
          metrics. Portfolio total stays at the bottom of the grid.
        </p>
        {properties.length > 0 ? (
          <p className="mt-3 text-base text-[var(--muted-foreground)]" aria-label="Properties in this view">
            <span className="font-semibold text-[var(--foreground)]">
              {properties.length} propert{properties.length === 1 ? "y" : "ies"}:
            </span>{" "}
            {properties.map((p) => p.nickname).join(" · ")}
          </p>
        ) : null}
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
                      col.type === "summary" || col.type === "ratio"
                        ? "portfolio-grid__metric--summary"
                        : ""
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
                    const display = displayForColumn(row.sheet, col);
                    return (
                      <td
                        key={col.key}
                        className={`portfolio-grid__value ${
                          col.type === "summary" || col.type === "ratio"
                            ? "portfolio-grid__value--summary"
                            : ""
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
            </tbody>
            <tfoot>
              <tr className="portfolio-grid__row--total">
                <th scope="row" className="portfolio-grid__property portfolio-grid__property--total">
                  Portfolio total
                </th>
                {metricColumns.map((col) => {
                  const display = displayForColumn(portfolioTotalsSheet, col);
                  return (
                    <td
                      key={col.key}
                      className={`portfolio-grid__value portfolio-grid__value--total ${
                        col.type === "summary" || col.type === "ratio"
                          ? "portfolio-grid__value--summary"
                          : ""
                      }`}
                      title={display}
                    >
                      {display}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <p className="text-sm text-[var(--muted-foreground)]">
        Portfolio total sums every property row plus shared overhead using the same annual figures as each
        worksheet. Percentage columns (OpEx / income %, NOI margin %) are calculated from those combined
        dollar totals — not by adding each property&apos;s percentage. Click a property name or amount to
        open that worksheet. Ownership filters above still apply when selected. If a property is missing
        here, check that it is not archived and that no ownership filter is selected.
      </p>
    </div>
  );
}

// Re-export helper key for tests / callers that previously imported from this module shape.
export { portfolioCategoryKey };
