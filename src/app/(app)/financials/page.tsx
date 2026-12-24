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
import {
  ownershipKindLabel,
  ownershipKindWhere,
  parseOwnershipKind,
} from "@/lib/ownership-kind";

export default async function FinancialsPage({
  searchParams,
}: {
  searchParams: Promise<{
    year?: string;
    view?: string;
    propertyId?: string;
    entityId?: string;
    ownerKind?: string;
  }>;
}) {
  const session = await requirePermission(PERMISSIONS.FINANCIALS_READ);
  const params = await searchParams;
  const year = Number(params.year) || new Date().getFullYear();
  const view = params.view === "shared" ? "shared" : params.view === "property" ? "property" : "comparison";
  const ownerKind = parseOwnershipKind(params.ownerKind);
  const canEdit = hasPermission(session.user.permissions, PERMISSIONS.FINANCIALS_WRITE);

  const propertyFilter = await getPropertyAccessFilter(
    session.user.id,
    session.user.organizationId,
    session.user.roleKey,
  );

  const [properties, entities] = await Promise.all([
    prisma.property.findMany({
      where: {
        ...propertyFilter,
        status: "ACTIVE",
        ...ownershipKindWhere(ownerKind),
        ...(params.entityId ? { ownershipEntityId: params.entityId } : {}),
      },
      select: {
        id: true,
        nickname: true,
        ownershipEntityId: true,
        ownershipEntity: { select: { name: true, entityType: true } },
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

  const csvHref = `/api/financials/export?year=${year}&ownerKind=${ownerKind}${
    params.entityId ? `&entityId=${params.entityId}` : ""
  }`;

  return (
    <div className="space-y-6 animate-fade-up">
      <BackLink href="/home" label="Back to Home" />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-semibold md:text-5xl">Portfolio Profit &amp; Loss</h1>
          <p className="mt-2 text-xl text-[var(--muted-foreground)]">
            Cash-basis management reporting. Showing {ownershipKindLabel(ownerKind).toLowerCase()}.
            Edit any property from here or open its Financials tab.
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
          Show{" "}
          <select
            name="ownerKind"
            defaultValue={ownerKind}
            className="ml-2 min-h-12 rounded-xl border-2 border-[var(--border-strong)] px-3"
          >
            <option value="all">Cash and IRA</option>
            <option value="cash">Cash / personal only</option>
            <option value="ira">IRA only</option>
          </select>
        </label>
        <label className="text-lg">
          Ownership entity{" "}
          <select
            name="entityId"
            defaultValue={params.entityId || ""}
            className="ml-2 min-h-12 rounded-xl border-2 border-[var(--border-strong)] px-3"
          >
            <option value="">All entities</option>
            {entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
                {e.entityType ? ` (${e.entityType})` : ""}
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

      <div className="grid gap-4 rounded-2xl border border-[var(--border)] bg-[var(--muted)] p-5 md:grid-cols-4">
        <Metric label="Portfolio income" value={formatCents(comparison.worksheets.reduce((s, w) => s + w.sheet.totals.income, BigInt(0)) + comparison.shared.totals.income)} />
        <Metric label="NOI" value={formatCents(comparison.worksheets.reduce((s, w) => s + w.sheet.totals.noi, BigInt(0)) + comparison.shared.totals.noi)} />
        <Metric label="Net P&L" value={formatCents(comparison.worksheets.reduce((s, w) => s + w.sheet.totals.netPnl, BigInt(0)) + comparison.shared.totals.netPnl)} />
        <Metric label="Cash flow" value={formatCents(comparison.worksheets.reduce((s, w) => s + w.sheet.totals.cashFlow, BigInt(0)) + comparison.shared.totals.cashFlow)} />
      </div>

      {view === "comparison" ? (
        <PortfolioComparison
          year={year}
          properties={properties}
          worksheets={comparison.worksheets}
          shared={comparison.shared}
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

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-sm uppercase tracking-wide text-[var(--muted-foreground)]">{label}</p>
      <p className="text-2xl font-semibold">{value}</p>
    </div>
  );
}
