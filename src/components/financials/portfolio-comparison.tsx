import Link from "next/link";
import { formatCents } from "@/lib/accounting/money";
import { ScrollableDataTable } from "@/components/ui/scrollable-data-table";

type Sheet = {
  totals: {
    income: bigint;
    operatingExpenses: bigint;
    noi: bigint;
    otherPnlExpenses: bigint;
    netPnl: bigint;
    cashFlow: bigint;
  };
  rows: Array<{
    category: { id: string; name: string; kind: string; propertyId: string | null };
    annualCents: bigint;
  }>;
};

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
  const byId = new Map(worksheets.map((w) => [w.propertyId, w.sheet]));

  const metrics: Array<{ key: keyof Sheet["totals"]; label: string }> = [
    { key: "income", label: "Income" },
    { key: "operatingExpenses", label: "Operating expenses" },
    { key: "noi", label: "NOI" },
    { key: "otherPnlExpenses", label: "Other P&L expenses" },
    { key: "netPnl", label: "Net profit / loss" },
    { key: "cashFlow", label: "Cash flow" },
  ];

  const propertyCount = properties.length;
  const minWidthClass =
    propertyCount > 4
      ? "min-w-[64rem]"
      : propertyCount > 2
        ? "min-w-[48rem]"
        : undefined;

  return (
    <div className="min-w-0 space-y-4">
      <h2 className="text-2xl font-semibold">{year} property comparison</h2>
      <ScrollableDataTable
        stickyFirstColumn
        maxHeightClassName="max-h-[min(60vh,28rem)]"
        tableClassName={minWidthClass}
      >
        <thead className="sticky top-0 z-[4] bg-[var(--muted)]">
          <tr>
            <th className="bg-[var(--muted)] px-3 py-3 font-semibold">Metric</th>
            {properties.map((p) => (
              <th key={p.id} className="px-3 py-3 text-right font-semibold">
                <Link href={`/properties/${p.id}?tab=financials&year=${year}`} className="underline">
                  {p.nickname}
                </Link>
              </th>
            ))}
            <th className="px-3 py-3 text-right font-semibold">Shared overhead</th>
            <th className="px-3 py-3 text-right font-semibold">Total</th>
          </tr>
        </thead>
        <tbody>
          {metrics.map((m) => {
            const values = properties.map((p) => byId.get(p.id)?.totals[m.key] ?? BigInt(0));
            const sharedVal = shared.totals[m.key];
            const total = values.reduce((s, v) => s + v, BigInt(0)) + sharedVal;
            return (
              <tr key={m.key} className="border-t border-[var(--border)]">
                <td className="bg-white px-3 py-2 font-medium">{m.label}</td>
                {values.map((v, i) => (
                  <td key={properties[i].id} className="financial-table-cell-num px-3 py-2 text-right">
                    <Link
                      href={`/financials?view=property&propertyId=${properties[i].id}&year=${year}`}
                      className="hover:underline"
                    >
                      {formatCents(v)}
                    </Link>
                  </td>
                ))}
                <td className="financial-table-cell-num px-3 py-2 text-right">
                  <Link href={`/financials?view=shared&year=${year}`} className="hover:underline">
                    {formatCents(sharedVal)}
                  </Link>
                </td>
                <td className="financial-table-cell-num px-3 py-2 text-right font-semibold">
                  {formatCents(total)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </ScrollableDataTable>
      <p className="text-[var(--muted-foreground)]">
        Click a property amount to open that property&apos;s editable worksheet. Shared overhead is
        tracked once and never auto-copied onto properties.
      </p>
    </div>
  );
}
