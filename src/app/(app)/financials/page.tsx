import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePermission, getPropertyAccessFilter } from "@/lib/session";
import { PERMISSIONS } from "@/lib/permissions";
import { hasPermission } from "@/lib/auth";
import { BackLink } from "@/components/layout/back-link";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PropertyFinancialsPanel } from "@/components/financials/property-financials-panel";
import { PortfolioComparison } from "@/components/financials/portfolio-comparison";
import {
  buildPropertyYearWorksheet,
  buildPortfolioYearComparison,
  listLedgerEntries,
} from "@/services/ledger";
import { formatCents } from "@/lib/accounting/money";
import { formatCurrency } from "@/lib/utils";

export default async function FinancialsPage({
  searchParams,
}: {
  searchParams: Promise<{
    year?: string;
    view?: string;
    propertyId?: string;
    entityId?: string;
  }>;
}) {
  const session = await requirePermission(PERMISSIONS.FINANCIALS_READ);
  const params = await searchParams;
  const year = Number(params.year) || new Date().getFullYear();
  const view = params.view === "shared" ? "shared" : params.view === "property" ? "property" : "comparison";
  const canEdit = hasPermission(session.user.permissions, PERMISSIONS.FINANCIALS_WRITE);

  const propertyFilter = await getPropertyAccessFilter(
    session.user.id,
    session.user.organizationId,
    session.user.roleKey,
  );

  // Match the Properties list: every non-deleted portfolio property, including
  // those with blank financials. Optional ownership entity filter still applies.
  const [properties, entities] = await Promise.all([
    prisma.property.findMany({
      where: {
        ...propertyFilter,
        ...(params.entityId ? { ownershipEntityId: params.entityId } : {}),
      },
      select: {
        id: true,
        nickname: true,
        ownershipEntityId: true,
        ownershipEntity: { select: { name: true } },
        valuations: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { estimatedValue: true },
        },
      },
      orderBy: { nickname: "asc" },
    }),
    prisma.ownershipEntity.findMany({
      where: { organizationId: session.user.organizationId, deletedAt: null },
      orderBy: { name: "asc" },
    }),
  ]);

  const selectedPropertyId =
    params.propertyId && properties.some((p) => p.id === params.propertyId)
      ? params.propertyId
      : properties[0]?.id;

  const comparison = await buildPortfolioYearComparison({
    organizationId: session.user.organizationId,
    year,
    propertyIds: properties.map((p) => p.id),
  });

  const focusWorksheet =
    view === "shared"
      ? comparison.shared
      : selectedPropertyId
        ? await buildPropertyYearWorksheet({
            organizationId: session.user.organizationId,
            propertyId: selectedPropertyId,
            year,
          })
        : null;

  const focusEntries =
    view === "shared"
      ? await listLedgerEntries({
          organizationId: session.user.organizationId,
          propertyId: null,
          start: new Date(Date.UTC(year, 0, 1)),
          end: new Date(Date.UTC(year, 11, 31)),
        })
      : selectedPropertyId
        ? await listLedgerEntries({
            organizationId: session.user.organizationId,
            propertyId: selectedPropertyId,
            start: new Date(Date.UTC(year, 0, 1)),
            end: new Date(Date.UTC(year, 11, 31)),
          })
        : [];

  const csvHref = `/api/financials/export?year=${year}${params.entityId ? `&entityId=${params.entityId}` : ""}`;

  const portfolioValue = properties.reduce((sum, property) => {
    const estimated = property.valuations[0]?.estimatedValue;
    if (estimated == null) return sum;
    const amount = Number(estimated.toString());
    return Number.isFinite(amount) ? sum + amount : sum;
  }, 0);

  return (
    <div className="min-w-0 space-y-6 animate-fade-up">
      <BackLink href="/home" label="Back to Home" />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-semibold md:text-5xl">Portfolio Profit &amp; Loss</h1>
          <p className="mt-2 text-xl text-[var(--muted-foreground)]">
            Cash-basis management reporting for {properties.length} propert
            {properties.length === 1 ? "y" : "ies"}
            {params.entityId ? " in the selected ownership filter" : " in the portfolio"}. Edit any
            property from here or open its Financials tab.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary">
            <a href={csvHref}>Download CSV</a>
          </Button>
        </div>
      </div>

      <form className="flex flex-wrap gap-3 rounded-2xl border border-[var(--border)] bg-white p-4">
        <label className="text-lg">
          Year{" "}
          <input
            name="year"
            type="number"
            defaultValue={year}
            className="ml-2 min-h-12 w-28 rounded-xl border-2 border-[var(--border-strong)] px-3"
          />
        </label>
        <label className="text-lg">
          Ownership{" "}
          <select
            name="entityId"
            defaultValue={params.entityId || ""}
            className="ml-2 min-h-12 rounded-xl border-2 border-[var(--border-strong)] px-3"
          >
            <option value="">All entities</option>
            {entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-lg">
          View{" "}
          <select
            name="view"
            defaultValue={view}
            className="ml-2 min-h-12 rounded-xl border-2 border-[var(--border-strong)] px-3"
          >
            <option value="comparison">Property comparison</option>
            <option value="property">One property worksheet</option>
            <option value="shared">Shared portfolio overhead</option>
          </select>
        </label>
        {view === "property" ? (
          <label className="text-lg">
            Property{" "}
            <select
              name="propertyId"
              defaultValue={selectedPropertyId || ""}
              className="ml-2 min-h-12 rounded-xl border-2 border-[var(--border-strong)] px-3"
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nickname}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <Button type="submit">Apply</Button>
      </form>

      {properties.length === 0 ? (
        <Alert tone="info" title="No properties yet">
          <Link href="/properties/new" className="font-semibold underline">
            Add a property
          </Link>{" "}
          to start tracking income and expenses.
        </Alert>
      ) : null}

      <div className="grid gap-4 rounded-2xl border border-[var(--border)] bg-[var(--muted)] p-5 sm:grid-cols-2 lg:grid-cols-5">
        <Metric
          label="Portfolio value"
          value={formatCurrency(portfolioValue)}
          hint="Sum of estimated values for the properties in this view"
        />
        <Metric label="Portfolio income" value={formatCents(comparison.worksheets.reduce((s, w) => s + w.sheet.totals.income, BigInt(0)) + comparison.shared.totals.income)} />
        <Metric label="NOI" value={formatCents(comparison.worksheets.reduce((s, w) => s + w.sheet.totals.noi, BigInt(0)) + comparison.shared.totals.noi)} />
        <Metric label="Net P&L" value={formatCents(comparison.worksheets.reduce((s, w) => s + w.sheet.totals.netPnl, BigInt(0)) + comparison.shared.totals.netPnl)} />
        <Metric label="Cash flow" value={formatCents(comparison.worksheets.reduce((s, w) => s + w.sheet.totals.cashFlow, BigInt(0)) + comparison.shared.totals.cashFlow)} />
      </div>

      {view === "comparison" ? (
        <PortfolioComparison
          year={year}
          properties={properties.map((p) => ({ id: p.id, nickname: p.nickname }))}
          worksheets={comparison.worksheets.map((w) => ({
            propertyId: w.propertyId,
            sheet: {
              totals: {
                income: w.sheet.totals.income.toString(),
                operatingExpenses: w.sheet.totals.operatingExpenses.toString(),
                noi: w.sheet.totals.noi.toString(),
                otherPnlExpenses: w.sheet.totals.otherPnlExpenses.toString(),
                netPnl: w.sheet.totals.netPnl.toString(),
                cashFlow: w.sheet.totals.cashFlow.toString(),
              },
              rows: w.sheet.rows.map((row) => ({
                category: {
                  id: row.category.id,
                  name: row.category.name,
                  kind: row.category.kind,
                  propertyId: row.category.propertyId,
                },
                annualCents: row.annualCents.toString(),
              })),
            },
          }))}
          shared={{
            totals: {
              income: comparison.shared.totals.income.toString(),
              operatingExpenses: comparison.shared.totals.operatingExpenses.toString(),
              noi: comparison.shared.totals.noi.toString(),
              otherPnlExpenses: comparison.shared.totals.otherPnlExpenses.toString(),
              netPnl: comparison.shared.totals.netPnl.toString(),
              cashFlow: comparison.shared.totals.cashFlow.toString(),
            },
            rows: comparison.shared.rows.map((row) => ({
              category: {
                id: row.category.id,
                name: row.category.name,
                kind: row.category.kind,
                propertyId: row.category.propertyId,
              },
              annualCents: row.annualCents.toString(),
            })),
          }}
        />
      ) : focusWorksheet ? (
        <PropertyFinancialsPanel
          propertyId={view === "shared" ? null : selectedPropertyId || null}
          propertyLabel={
            view === "shared"
              ? "Shared portfolio overhead"
              : properties.find((p) => p.id === selectedPropertyId)?.nickname || "Property"
          }
          year={focusWorksheet.year}
          canEdit={canEdit}
          totals={{
            income: focusWorksheet.totals.income.toString(),
            operatingExpenses: focusWorksheet.totals.operatingExpenses.toString(),
            noi: focusWorksheet.totals.noi.toString(),
            otherPnlExpenses: focusWorksheet.totals.otherPnlExpenses.toString(),
            netPnl: focusWorksheet.totals.netPnl.toString(),
            cashFlow: focusWorksheet.totals.cashFlow.toString(),
          }}
          rows={focusWorksheet.rows.map((row) => ({
            category: {
              id: row.category.id,
              name: row.category.name,
              kind: row.category.kind,
              propertyId: row.category.propertyId,
              sortOrder: row.category.sortOrder,
            },
            annualCents: row.annualCents.toString(),
            cells: Object.fromEntries(
              Object.entries(row.cells).map(([month, cell]) => [
                Number(month),
                {
                  categoryId: cell.categoryId,
                  transactionCents: cell.transactionCents.toString(),
                  adjustmentCents: cell.adjustmentCents.toString(),
                  totalCents: cell.totalCents.toString(),
                  hasTransactions: cell.hasTransactions,
                  hasAdjustment: cell.hasAdjustment,
                },
              ]),
            ),
          }))}
          entries={focusEntries.map((entry) => ({
            id: entry.id,
            entryDate: entry.entryDate.toISOString(),
            payee: entry.payee,
            description: entry.description,
            voidedAt: entry.voidedAt?.toISOString() ?? null,
            splits: entry.splits.map((split) => ({
              amountCents: split.amountCents.toString(),
              category: { name: split.category.name, kind: split.category.kind },
            })),
          }))}
        />
      ) : null}
    </div>
  );
}

function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div>
      <p className="text-sm uppercase tracking-wide text-[var(--muted-foreground)]">{label}</p>
      <p className="text-2xl font-semibold">{value}</p>
      {hint ? <p className="mt-1 text-sm text-[var(--muted-foreground)]">{hint}</p> : null}
    </div>
  );
}
