import Link from "next/link";
import { formatCents } from "@/lib/accounting/money";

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

  const columns: Array<{
    id: string;
    label: string;
    href: string;
    values: Record<string, bigint>;
  }> = [
    ...properties.map((p) => ({
      id: p.id,
      label: p.nickname,
      href: `/financials?view=property&propertyId=${p.id}&year=${year}`,
      values: Object.fromEntries(
        metrics.map((m) => [m.key, byId.get(p.id)?.totals[m.key] ?? BigInt(0)]),
      ) as Record<string, bigint>,
    })),
    {
      id: "shared",
      label: "Shared overhead",
      href: `/financials?view=shared&year=${year}`,
      values: Object.fromEntries(metrics.map((m) => [m.key, shared.totals[m.key]])) as Record<
        string,
        bigint
      >,
    },
  ];

  const portfolioTotals = Object.fromEntries(
    metrics.map((m) => [
      m.key,
      columns.reduce((sum, col) => sum + (col.values[m.key] ?? BigInt(0)), BigInt(0)),
    ]),
  ) as Record<string, bigint>;

  return (
    <div className="min-w-0 space-y-4">
      <h2 className="text-2xl font-semibold">{year} property comparison</h2>
      <p className="text-[var(--muted-foreground)]">
        Each property is listed vertically so the full comparison fits the page width.
      </p>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {columns.map((col) => (
          <article
            key={col.id}
            className="rounded-2xl border border-[var(--border)] bg-white p-4"
          >
            <h3 className="text-xl font-semibold">
              <Link href={col.href} className="underline-offset-2 hover:underline">
                {col.label}
              </Link>
            </h3>
            <dl className="mt-3 space-y-2">
              {metrics.map((m) => (
                <div key={m.key} className="flex items-baseline justify-between gap-3">
                  <dt className="text-[var(--muted-foreground)]">{m.label}</dt>
                  <dd className="financial-table-cell-num font-medium">
                    <Link href={col.href} className="hover:underline">
                      {formatCents(col.values[m.key] ?? BigInt(0))}
                    </Link>
                  </dd>
                </div>
              ))}
            </dl>
          </article>
        ))}

        <article className="rounded-2xl border border-[var(--border-strong)] bg-[var(--muted)] p-4 sm:col-span-2 xl:col-span-1">
          <h3 className="text-xl font-semibold">Portfolio total</h3>
          <dl className="mt-3 space-y-2">
            {metrics.map((m) => (
              <div key={m.key} className="flex items-baseline justify-between gap-3">
                <dt className="text-[var(--muted-foreground)]">{m.label}</dt>
                <dd className="financial-table-cell-num font-semibold">
                  {formatCents(portfolioTotals[m.key] ?? BigInt(0))}
                </dd>
              </div>
            ))}
          </dl>
        </article>
      </div>

      <p className="text-[var(--muted-foreground)]">
        Click a property to open its editable worksheet. Shared overhead is tracked once and never
        auto-copied onto properties.
      </p>
    </div>
  );
}
