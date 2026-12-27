import Link from "next/link";
import { formatCents } from "@/lib/accounting/money";
import { FinancialSpreadsheet } from "@/components/ui/financial-spreadsheet";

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

  const valueColCount = properties.length + 2; // properties + shared + total
  const metricShare = 14;
  const valueShare = (100 - metricShare) / Math.max(valueColCount, 1);

  return (
    <div className="min-w-0 space-y-4">
      <h2 className="text-2xl font-semibold">{year} property comparison</h2>
      <FinancialSpreadsheet caption={`${year} property comparison spreadsheet`}>
        <colgroup>
          <col style={{ width: `${metricShare}%` }} />
          {Array.from({ length: valueColCount }, (_, i) => (
            <col key={i} style={{ width: `${valueShare}%` }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th className="financial-spreadsheet__label">Metric</th>
            {properties.map((p) => (
              <th key={p.id} className="financial-spreadsheet__num" title={p.nickname}>
                <Link
                  href={`/properties/${p.id}?tab=financials&year=${year}`}
                  className="underline"
                >
                  {p.nickname}
                </Link>
              </th>
            ))}
            <th className="financial-spreadsheet__num">Shared</th>
            <th className="financial-spreadsheet__num">Total</th>
          </tr>
        </thead>
        <tbody>
          {metrics.map((m) => {
            const values = properties.map((p) => byId.get(p.id)?.totals[m.key] ?? BigInt(0));
            const sharedVal = shared.totals[m.key];
            const total = values.reduce((s, v) => s + v, BigInt(0)) + sharedVal;
            return (
              <tr key={m.key} className="border-t border-[var(--border)]">
                <td className="financial-spreadsheet__label" title={m.label}>
                  {m.label}
                </td>
                {values.map((v, i) => (
                  <td key={properties[i].id} className="financial-spreadsheet__num">
                    <Link
                      href={`/financials?view=property&propertyId=${properties[i].id}&year=${year}`}
                      className="hover:underline"
                      title={formatCents(v)}
                    >
                      {formatCents(v)}
                    </Link>
                  </td>
                ))}
                <td className="financial-spreadsheet__num">
                  <Link
                    href={`/financials?view=shared&year=${year}`}
                    className="hover:underline"
                    title={formatCents(sharedVal)}
                  >
                    {formatCents(sharedVal)}
                  </Link>
                </td>
                <td className="financial-spreadsheet__num font-semibold" title={formatCents(total)}>
                  {formatCents(total)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </FinancialSpreadsheet>
      <p className="text-[var(--muted-foreground)]">
        Click a property amount to open that property&apos;s editable worksheet. Shared overhead is
        tracked once and never auto-copied onto properties.
      </p>
    </div>
  );
}
