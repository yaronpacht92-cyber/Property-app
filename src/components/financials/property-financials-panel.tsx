"use client";

import { useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert } from "@/components/ui/alert";
import { FinancialSpreadsheet } from "@/components/ui/financial-spreadsheet";
import { formatCents, centsToInputDollars } from "@/lib/accounting/money";
import { kindLabel } from "@/lib/accounting/defaults";
import {
  archiveCategoryAction,
  createCategoryAction,
  createLedgerEntryAction,
  renameCategoryAction,
  saveWorksheetCellAction,
  voidLedgerEntryAction,
} from "@/server/actions/ledger";

type Category = {
  id: string;
  name: string;
  kind: "INCOME" | "OPERATING_EXPENSE" | "OTHER_PNL_EXPENSE" | "NON_PNL_CASH";
  propertyId: string | null;
  sortOrder: number;
};

type Cell = {
  categoryId: string;
  transactionCents: string;
  adjustmentCents: string;
  totalCents: string;
  hasTransactions: boolean;
  hasAdjustment: boolean;
};

type Row = {
  category: Category;
  cells: Record<number, Cell>;
  annualCents: string;
};

type Totals = {
  income: string;
  operatingExpenses: string;
  noi: string;
  otherPnlExpenses: string;
  netPnl: string;
  cashFlow: string;
};

type Entry = {
  id: string;
  entryDate: string;
  payee: string | null;
  description: string | null;
  voidedAt: string | null;
  splits: Array<{ amountCents: string; category: { name: string; kind: string } }>;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const KIND_ORDER = ["INCOME", "OPERATING_EXPENSE", "OTHER_PNL_EXPENSE", "NON_PNL_CASH"] as const;

function sectionTitle(kind: string) {
  switch (kind) {
    case "INCOME":
      return "Income";
    case "OPERATING_EXPENSE":
      return "Operating expenses";
    case "OTHER_PNL_EXPENSE":
      return "Other P&L expenses";
    default:
      return "Cash movements (not in P&L)";
  }
}

export function PropertyFinancialsPanel({
  propertyId,
  propertyLabel,
  year: initialYear,
  rows,
  totals,
  entries,
  canEdit,
}: {
  propertyId: string | null;
  propertyLabel: string;
  year: number;
  rows: Row[];
  totals: Totals;
  entries: Entry[];
  canEdit: boolean;
}) {
  const [year, setYear] = useState(initialYear);
  const [view, setView] = useState<"pnl" | "transactions">("pnl");
  const [mode, setMode] = useState<"year" | "month">("year");
  const [monthFocus, setMonthFocus] = useState(new Date().getMonth() + 1);
  const [editing, setEditing] = useState<{ categoryId: string; month: number } | null>(null);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [showCategories, setShowCategories] = useState(false);

  const grouped = useMemo(() => {
    return KIND_ORDER.map((kind) => ({
      kind,
      rows: rows.filter((r) => r.category.kind === kind),
    })).filter((g) => g.rows.length > 0);
  }, [rows]);

  function openCell(row: Row, month: number) {
    if (!canEdit) return;
    const cell = row.cells[month];
    const total = BigInt(cell.totalCents);
    // Show magnitude for expenses in the input
    setDraft(centsToInputDollars(total === BigInt(0) && !cell.hasTransactions && !cell.hasAdjustment ? null : total));
    setEditing({ categoryId: row.category.id, month });
    setMessage(null);
    setError(null);
  }

  function saveCell(categoryId: string, month: number, clear = false) {
    const formData = new FormData();
    formData.set("propertyId", propertyId ?? "shared");
    formData.set("categoryId", categoryId);
    formData.set("year", String(year));
    formData.set("month", String(month));
    formData.set("amount", draft);
    if (clear) formData.set("clear", "1");
    startTransition(async () => {
      const result = await saveWorksheetCellAction(formData);
      if (result?.error) {
        setError(result.error);
        setMessage(null);
      } else {
        setMessage(result?.success || "Saved.");
        setError(null);
        setEditing(null);
        // Soft refresh
        window.location.href = window.location.pathname + window.location.search.replace(/([?&])year=\d+/, `$1year=${year}`).replace(/\?$/, "") + (window.location.search.includes("year=") ? "" : `${window.location.search ? "&" : "?"}year=${year}`);
      }
    });
  }

  const editingRow = editing
    ? rows.find((r) => r.category.id === editing.categoryId)
    : null;
  const editingCell =
    editing && editingRow ? editingRow.cells[editing.month] : null;

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-3xl font-semibold">Profit &amp; Loss</h2>
          <p className="mt-1 text-lg text-[var(--muted-foreground)]">
            Cash-basis management report for {propertyLabel}. Rent, fees, taxes, insurance, and
            other property profile amounts sync here automatically. Edit any cell to customize;
            use the Transactions register for actual payments.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="year">Year</Label>
            <Input
              id="year"
              type="number"
              className="w-28"
              value={year}
              onChange={(e) => setYear(Number(e.target.value) || initialYear)}
              onBlur={() => {
                const url = new URL(window.location.href);
                url.searchParams.set("year", String(year));
                if (propertyId) url.searchParams.set("tab", "financials");
                window.location.href = url.toString();
              }}
            />
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant={view === "pnl" ? "default" : "secondary"}
              onClick={() => setView("pnl")}
            >
              P&amp;L worksheet
            </Button>
            <Button
              type="button"
              variant={view === "transactions" ? "default" : "secondary"}
              onClick={() => setView("transactions")}
            >
              Transactions
            </Button>
          </div>
        </div>
      </div>

      {message ? <Alert tone="success" title={message} /> : null}
      {error ? <Alert tone="danger" title={error} /> : null}

      {view === "pnl" ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={mode === "year" ? "default" : "outline"}
              onClick={() => setMode("year")}
            >
              Full year
            </Button>
            <Button
              type="button"
              variant={mode === "month" ? "default" : "outline"}
              onClick={() => setMode("month")}
            >
              Single month
            </Button>
            {mode === "month" ? (
              <select
                className="min-h-12 rounded-xl border-2 border-[var(--border-strong)] bg-white px-3 text-lg"
                value={monthFocus}
                onChange={(e) => setMonthFocus(Number(e.target.value))}
                aria-label="Month"
              >
                {MONTHS.map((label, i) => (
                  <option key={label} value={i + 1}>
                    {label}
                  </option>
                ))}
              </select>
            ) : null}
            {canEdit ? (
              <Button type="button" variant="secondary" onClick={() => setShowCategories((v) => !v)}>
                {showCategories ? "Hide categories" : "Edit categories"}
              </Button>
            ) : null}
          </div>

          {showCategories && canEdit ? (
            <CategoryManager propertyId={propertyId} />
          ) : null}

          {editing && editingRow && editingCell ? (
            <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--muted)] p-4">
              <p className="text-lg font-semibold">
                Edit {editingRow.category.name} · {MONTHS[editing.month - 1]} {year}
              </p>
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label htmlFor="cell-amount">Month total</Label>
                  <Input
                    id="cell-amount"
                    className="w-36 text-right"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    autoFocus
                    inputMode="decimal"
                  />
                </div>
                <Button
                  type="button"
                  size="small"
                  disabled={pending}
                  onClick={() => saveCell(editing.categoryId, editing.month)}
                >
                  Save
                </Button>
                <Button type="button" size="small" variant="outline" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="small"
                  variant="secondary"
                  disabled={pending}
                  onClick={() => saveCell(editing.categoryId, editing.month, true)}
                >
                  Clear adj.
                </Button>
              </div>
              {editingCell.hasTransactions ? (
                <p className="mt-2 text-sm text-[var(--muted-foreground)]">
                  Transactions: {formatCents(BigInt(editingCell.transactionCents))}. Saving sets the
                  month total; difference is stored as an adjustment.
                </p>
              ) : null}
            </div>
          ) : null}

          <FinancialSpreadsheet caption={`Profit and loss spreadsheet for ${propertyLabel}`}>
            <colgroup>
              {mode === "year" ? (
                <>
                  <col style={{ width: "14%" }} />
                  {MONTHS.map((label) => (
                    <col key={label} style={{ width: "6.35%" }} />
                  ))}
                  <col style={{ width: "9.8%" }} />
                </>
              ) : (
                <>
                  <col style={{ width: "55%" }} />
                  <col style={{ width: "22%" }} />
                  <col style={{ width: "23%" }} />
                </>
              )}
            </colgroup>
            <thead>
              <tr>
                <th className="financial-spreadsheet__label">Category</th>
                {(mode === "year"
                  ? MONTHS.map((m, i) => ({ label: m, month: i + 1 }))
                  : [{ label: MONTHS[monthFocus - 1], month: monthFocus }]
                ).map((col) => (
                  <th key={col.month} className="financial-spreadsheet__num">
                    {col.label}
                  </th>
                ))}
                <th className="financial-spreadsheet__num">Year total</th>
              </tr>
            </thead>
            <tbody>
              {grouped.map((group) => (
                <FragmentSection
                  key={group.kind}
                  title={sectionTitle(group.kind)}
                  colSpan={(mode === "year" ? 12 : 1) + 2}
                >
                  {group.rows.map((row) => (
                    <tr key={row.category.id} className="border-t border-[var(--border)]">
                      <td
                        className="financial-spreadsheet__label"
                        title={
                          row.category.propertyId
                            ? `${row.category.name} (this property)`
                            : row.category.name
                        }
                      >
                        {row.category.name}
                        {row.category.propertyId ? (
                          <span className="ml-1 text-[0.85em] font-normal text-[var(--muted-foreground)]">
                            *
                          </span>
                        ) : null}
                      </td>
                      {(mode === "year" ? MONTHS.map((_, i) => i + 1) : [monthFocus]).map((m) => {
                        const cell = row.cells[m];
                        const isEditing =
                          editing?.categoryId === row.category.id && editing.month === m;
                        const blank =
                          !cell.hasTransactions &&
                          !cell.hasAdjustment &&
                          cell.totalCents === "0";
                        const display = blank ? "—" : formatCents(BigInt(cell.totalCents));
                        return (
                          <td key={m} className="financial-spreadsheet__num">
                            <button
                              type="button"
                              className={`financial-spreadsheet__cell-btn ${blank ? "is-blank" : ""} ${
                                cell.hasAdjustment ? "is-adjusted" : ""
                              } ${isEditing ? "is-editing" : ""}`}
                              onClick={() => openCell(row, m)}
                              disabled={!canEdit}
                              title={
                                cell.hasAdjustment
                                  ? `Includes worksheet adjustment of ${formatCents(BigInt(cell.adjustmentCents))}`
                                  : blank
                                    ? "Not entered"
                                    : display
                              }
                            >
                              {display}
                            </button>
                          </td>
                        );
                      })}
                      <td
                        className="financial-spreadsheet__num font-semibold"
                        title={formatCents(BigInt(row.annualCents))}
                      >
                        {formatCents(BigInt(row.annualCents))}
                      </td>
                    </tr>
                  ))}
                </FragmentSection>
              ))}
              <tr className="border-t-2 border-[var(--border-strong)] bg-[var(--muted)]">
                <td className="financial-spreadsheet__label font-semibold">
                  Net operating income (NOI)
                </td>
                <td colSpan={mode === "year" ? 12 : 1} />
                <td
                  className="financial-spreadsheet__num font-semibold"
                  title={formatCents(BigInt(totals.noi))}
                >
                  {formatCents(BigInt(totals.noi))}
                </td>
              </tr>
              <tr className="bg-[var(--muted)]">
                <td className="financial-spreadsheet__label font-semibold">Net profit / loss</td>
                <td colSpan={mode === "year" ? 12 : 1} />
                <td
                  className="financial-spreadsheet__num font-semibold"
                  title={formatCents(BigInt(totals.netPnl))}
                >
                  {formatCents(BigInt(totals.netPnl))}
                </td>
              </tr>
              <tr className="bg-[var(--info-soft)]">
                <td className="financial-spreadsheet__label font-semibold">
                  Cash flow (excl. depreciation)
                </td>
                <td colSpan={mode === "year" ? 12 : 1} />
                <td
                  className="financial-spreadsheet__num font-semibold"
                  title={formatCents(BigInt(totals.cashFlow))}
                >
                  {formatCents(BigInt(totals.cashFlow))}
                </td>
              </tr>
            </tbody>
          </FinancialSpreadsheet>
          <p className="text-sm text-[var(--muted-foreground)]">
            Full-year spreadsheet fits the page width on desktop and laptop screens. Dotted
            underline = worksheet adjustment on top of transactions. Em dash = not entered. * =
            property-specific category. Calculated rows (NOI, net P&amp;L, cash flow) cannot be
            typed over.
          </p>
        </>
      ) : (
        <TransactionsPanel
          propertyId={propertyId}
          categories={rows.map((r) => r.category)}
          entries={entries}
          canEdit={canEdit}
          year={year}
        />
      )}
    </div>
  );
}

function FragmentSection({
  title,
  children,
  colSpan,
}: {
  title: string;
  children: React.ReactNode;
  colSpan: number;
}) {
  const trailingCols = Math.max(colSpan - 1, 0);
  return (
    <>
      <tr className="bg-[var(--surface)]">
        <td className="financial-spreadsheet__label px-1 py-1.5 text-[0.9em] font-semibold uppercase tracking-wide text-[var(--brand)]">
          {title}
        </td>
        {trailingCols > 0 ? (
          <td colSpan={trailingCols} className="bg-[var(--surface)]" aria-hidden />
        ) : null}
      </tr>
      {children}
    </>
  );
}

function CategoryManager({ propertyId }: { propertyId: string | null }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  return (
    <form
      className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--muted)] p-4"
      action={(formData) => {
        formData.set("propertyId", propertyId ?? "portfolio");
        startTransition(async () => {
          const result = await createCategoryAction(formData);
          if (result?.error) setError(result.error);
          else {
            setMessage(result?.success || "Added.");
            setError(null);
            window.location.reload();
          }
        });
      }}
    >
      <h3 className="text-xl font-semibold">Add a category</h3>
      <p className="text-[var(--muted-foreground)]">
        Category type (income vs expense) is locked after you save so history stays consistent.
        Renaming later does not change the type.
      </p>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="cat-name">Name</Label>
          <Input id="cat-name" name="name" required placeholder="Pool maintenance" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="cat-kind">Type</Label>
          <select
            id="cat-kind"
            name="kind"
            className="min-h-14 w-full rounded-xl border-2 border-[var(--border-strong)] bg-white px-4 text-lg"
            defaultValue="OPERATING_EXPENSE"
          >
            <option value="INCOME">{kindLabel("INCOME")}</option>
            <option value="OPERATING_EXPENSE">{kindLabel("OPERATING_EXPENSE")}</option>
            <option value="OTHER_PNL_EXPENSE">{kindLabel("OTHER_PNL_EXPENSE")}</option>
            <option value="NON_PNL_CASH">{kindLabel("NON_PNL_CASH")}</option>
          </select>
        </div>
        <div className="flex items-end">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving..." : "Add category"}
          </Button>
        </div>
      </div>
      {error ? <p className="text-[var(--danger)]">{error}</p> : null}
      {message ? <p className="text-[var(--success)]">{message}</p> : null}
    </form>
  );
}

function TransactionsPanel({
  propertyId,
  categories,
  entries,
  canEdit,
  year,
}: {
  propertyId: string | null;
  categories: Category[];
  entries: Entry[];
  canEdit: boolean;
  year: number;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      {canEdit ? (
        <form
          className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--muted)] p-4"
          action={(formData) => {
            formData.set("propertyId", propertyId ?? "shared");
            startTransition(async () => {
              const result = await createLedgerEntryAction(formData);
              if (result?.error) setError(result.error);
              else window.location.reload();
            });
          }}
        >
          <h3 className="text-xl font-semibold">Add a transaction</h3>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="entryDate">Date</Label>
              <Input id="entryDate" name="entryDate" type="date" required defaultValue={`${year}-01-15`} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="amount">Amount</Label>
              <Input id="amount" name="amount" required inputMode="decimal" placeholder="150.00" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="categoryId">Category</Label>
              <select
                id="categoryId"
                name="categoryId"
                required
                className="min-h-14 w-full rounded-xl border-2 border-[var(--border-strong)] bg-white px-4 text-lg"
                defaultValue={categories[0]?.id}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({kindLabel(c.kind)})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="payee">Payee (optional)</Label>
              <Input id="payee" name="payee" />
            </div>
            <div className="space-y-1 md:col-span-2">
              <Label htmlFor="description">Description</Label>
              <Input id="description" name="description" />
            </div>
          </div>
          {error ? <p className="text-[var(--danger)]">{error}</p> : null}
          <Button type="submit" disabled={pending}>
            {pending ? "Saving..." : "Save transaction"}
          </Button>
        </form>
      ) : null}

      <div className="space-y-3">
        {entries.length === 0 ? (
          <Alert tone="info" title="No transactions yet">
            Add transactions here, or type monthly totals in the P&amp;L worksheet.
          </Alert>
        ) : (
          entries.map((entry) => (
            <article
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-white p-4"
            >
              <div>
                <p className="text-lg font-semibold">
                  {entry.entryDate.slice(0, 10)} · {entry.payee || entry.description || "Transaction"}
                </p>
                <p className="text-[var(--muted-foreground)]">
                  {entry.splits
                    .map((s) => `${s.category.name}: ${formatCents(BigInt(s.amountCents))}`)
                    .join(" · ")}
                </p>
              </div>
              {canEdit && !entry.voidedAt ? (
                <Button
                  type="button"
                  variant="outline"
                  size="small"
                  onClick={() => {
                    startTransition(async () => {
                      await voidLedgerEntryAction(entry.id);
                      window.location.reload();
                    });
                  }}
                >
                  Void
                </Button>
              ) : entry.voidedAt ? (
                <span className="text-[var(--danger)]">Voided</span>
              ) : null}
            </article>
          ))
        )}
      </div>
    </div>
  );
}

// Keep rename/archive available for future category table; referenced for tree-shaking stability
void renameCategoryAction;
void archiveCategoryAction;
