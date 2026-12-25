import { prisma } from "@/lib/db";
import {
  DEFAULT_INCOME_CATEGORY_NAMES,
  DEFAULT_LEDGER_CATEGORIES,
} from "@/lib/accounting/defaults";
import type { Cents } from "@/lib/accounting/money";
import { monthKey, computePeriodTotals, type CategoryMonthCell } from "@/lib/accounting/calc";
import type { LedgerCategoryKind, Prisma } from "@prisma/client";

const keptIncomeNames = new Set(
  DEFAULT_INCOME_CATEGORY_NAMES.map((name) => name.toLowerCase()),
);

export async function ensureDefaultCategories(organizationId: string) {
  const existingDefaults = await prisma.ledgerCategory.findMany({
    where: { organizationId, propertyId: null, isSystemDefault: true },
    select: { id: true, name: true, kind: true, archivedAt: true },
  });

  if (existingDefaults.length === 0) {
    await prisma.ledgerCategory.createMany({
      data: DEFAULT_LEDGER_CATEGORIES.map((c) => ({
        organizationId,
        name: c.name,
        kind: c.kind,
        sortOrder: c.sortOrder,
        isSystemDefault: true,
      })),
    });
    return;
  }

  const byName = new Map(existingDefaults.map((c) => [c.name.toLowerCase(), c]));

  // Hide default income categories that are no longer in the starter list.
  // Historical transactions stay; archived categories simply leave the worksheet.
  const retireIds = existingDefaults
    .filter(
      (c) =>
        c.kind === "INCOME" &&
        !c.archivedAt &&
        !keptIncomeNames.has(c.name.toLowerCase()),
    )
    .map((c) => c.id);

  if (retireIds.length) {
    await prisma.ledgerCategory.updateMany({
      where: { id: { in: retireIds } },
      data: { archivedAt: new Date() },
    });
  }

  // Ensure current default categories exist (e.g. Pet fees on older orgs).
  const missing = DEFAULT_LEDGER_CATEGORIES.filter(
    (seed) => !byName.has(seed.name.toLowerCase()),
  );
  if (missing.length) {
    await prisma.ledgerCategory.createMany({
      data: missing.map((c) => ({
        organizationId,
        name: c.name,
        kind: c.kind,
        sortOrder: c.sortOrder,
        isSystemDefault: true,
      })),
    });
  }

  // Restore kept defaults if they were archived earlier.
  const restoreIds = existingDefaults
    .filter(
      (c) =>
        c.archivedAt &&
        DEFAULT_LEDGER_CATEGORIES.some((seed) => seed.name.toLowerCase() === c.name.toLowerCase()),
    )
    .map((c) => c.id);
  if (restoreIds.length) {
    await prisma.ledgerCategory.updateMany({
      where: { id: { in: restoreIds } },
      data: { archivedAt: null },
    });
  }

  // Keep income sort order aligned with the starter list.
  for (const seed of DEFAULT_LEDGER_CATEGORIES.filter((c) => c.kind === "INCOME")) {
    const existing = byName.get(seed.name.toLowerCase());
    if (!existing) continue;
    await prisma.ledgerCategory.update({
      where: { id: existing.id },
      data: { sortOrder: seed.sortOrder, kind: seed.kind },
    });
  }
}

export async function listCategoriesForProperty(organizationId: string, propertyId: string) {
  await ensureDefaultCategories(organizationId);
  return prisma.ledgerCategory.findMany({
    where: {
      organizationId,
      archivedAt: null,
      OR: [{ propertyId: null }, { propertyId }],
    },
    orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
}

export async function listPortfolioCategories(organizationId: string) {
  await ensureDefaultCategories(organizationId);
  return prisma.ledgerCategory.findMany({
    where: { organizationId, archivedAt: null },
    orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
}

type DateRange = { start: Date; end: Date };

export function yearDateRange(year: number): DateRange {
  return {
    start: new Date(Date.UTC(year, 0, 1)),
    end: new Date(Date.UTC(year, 11, 31)),
  };
}

export function customDateRange(startIso: string, endIso: string): DateRange {
  return {
    start: new Date(startIso),
    end: new Date(endIso),
  };
}

/**
 * Build worksheet cells for one property (or shared overhead when propertyId is null)
 * for a calendar year (12 months).
 */
export async function buildPropertyYearWorksheet(input: {
  organizationId: string;
  propertyId: string | null;
  year: number;
}) {
  const categories = input.propertyId
    ? await listCategoriesForProperty(input.organizationId, input.propertyId)
    : await listPortfolioCategories(input.organizationId).then((cats) =>
        cats.filter((c) => c.propertyId === null),
      );

  const range = yearDateRange(input.year);

  const splits = await prisma.ledgerSplit.findMany({
    where: {
      entry: {
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        voidedAt: null,
        entryDate: { gte: range.start, lte: range.end },
      },
    },
    include: {
      entry: { select: { entryDate: true, propertyId: true } },
      category: true,
    },
  });

  const adjustments = await prisma.monthlyWorksheetAdjustment.findMany({
    where: {
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      year: input.year,
    },
  });

  const txnMap = new Map<string, Cents>(); // categoryId|month -> cents
  for (const split of splits) {
    const d = split.entry.entryDate;
    const m = d.getUTCMonth() + 1;
    const key = `${split.categoryId}|${m}`;
    txnMap.set(key, (txnMap.get(key) ?? BigInt(0)) + split.amountCents);
  }

  const adjMap = new Map<string, Cents>();
  for (const adj of adjustments) {
    adjMap.set(`${adj.categoryId}|${adj.month}`, adj.adjustmentCents);
  }

  const months = Array.from({ length: 12 }, (_, i) => i + 1);
  const rows = categories.map((cat) => {
    const cells: Record<number, CategoryMonthCell> = {};
    for (const m of months) {
      const key = `${cat.id}|${m}`;
      const transactionCents = txnMap.get(key) ?? BigInt(0);
      const adjustmentCents = adjMap.get(key) ?? BigInt(0);
      const hasTransactions = txnMap.has(key);
      const hasAdjustment = adjMap.has(key) && adjustmentCents !== BigInt(0);
      cells[m] = {
        categoryId: cat.id,
        kind: cat.kind,
        name: cat.name,
        propertyId: cat.propertyId,
        transactionCents,
        adjustmentCents,
        totalCents: transactionCents + adjustmentCents,
        hasTransactions,
        hasAdjustment,
      };
    }
    const annual = Object.values(cells).reduce((s, c) => s + c.totalCents, BigInt(0));
    return { category: cat, cells, annualCents: annual };
  });

  const annualCells = rows.map((r) => ({
    kind: r.category.kind,
    name: r.category.name,
    totalCents: r.annualCents,
  }));
  const totals = computePeriodTotals(annualCells);

  const monthlyTotals = months.map((m) =>
    computePeriodTotals(
      rows.map((r) => ({
        kind: r.category.kind,
        name: r.category.name,
        totalCents: r.cells[m].totalCents,
      })),
    ),
  );

  return { year: input.year, months, rows, totals, monthlyTotals };
}

export async function setWorksheetDesiredTotal(input: {
  organizationId: string;
  propertyId: string | null;
  categoryId: string;
  year: number;
  month: number;
  desiredCents: Cents | null; // null = clear adjustment (leave txns)
  userId: string;
}) {
  const rangeStart = new Date(Date.UTC(input.year, input.month - 1, 1));
  const rangeEnd = new Date(Date.UTC(input.year, input.month, 0));

  const splits = await prisma.ledgerSplit.findMany({
    where: {
      categoryId: input.categoryId,
      entry: {
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        voidedAt: null,
        entryDate: { gte: rangeStart, lte: rangeEnd },
      },
    },
  });
  const transactionCents = splits.reduce((s, x) => s + x.amountCents, BigInt(0));

  if (input.desiredCents === null) {
    await prisma.monthlyWorksheetAdjustment.deleteMany({
      where: {
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        categoryId: input.categoryId,
        year: input.year,
        month: input.month,
      },
    });
    return { transactionCents, adjustmentCents: BigInt(0), totalCents: transactionCents };
  }

  const adjustmentCents = input.desiredCents - transactionCents;

  // Unique with null propertyId is awkward in Postgres — use findFirst + upsert manually
  const existing = await prisma.monthlyWorksheetAdjustment.findFirst({
    where: {
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      categoryId: input.categoryId,
      year: input.year,
      month: input.month,
    },
  });

  if (existing) {
    await prisma.monthlyWorksheetAdjustment.update({
      where: { id: existing.id },
      data: { adjustmentCents, updatedById: input.userId },
    });
  } else if (adjustmentCents !== BigInt(0)) {
    await prisma.monthlyWorksheetAdjustment.create({
      data: {
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        categoryId: input.categoryId,
        year: input.year,
        month: input.month,
        adjustmentCents,
        updatedById: input.userId,
      },
    });
  }

  return {
    transactionCents,
    adjustmentCents,
    totalCents: transactionCents + adjustmentCents,
  };
}

/**
 * Seed monthly income totals onto the property P&L worksheet for the rest of the
 * current calendar year (current month through December). Uses worksheet adjustments
 * so amounts show on Financials without creating fake bank transactions.
 */
export async function seedPropertyMonthlyIncome(input: {
  organizationId: string;
  propertyId: string;
  userId: string;
  sources: Array<{ name: string; monthlyCents: Cents }>;
  year?: number;
  startMonth?: number;
}) {
  const sources = input.sources.filter((s) => s.monthlyCents > BigInt(0) && s.name.trim());
  if (!sources.length) return { seeded: 0 };

  await ensureDefaultCategories(input.organizationId);

  const year = input.year ?? new Date().getUTCFullYear();
  const startMonth = input.startMonth ?? new Date().getUTCMonth() + 1;

  let seeded = 0;
  for (const source of sources) {
    const name = source.name.trim();
    let category = await prisma.ledgerCategory.findFirst({
      where: {
        organizationId: input.organizationId,
        archivedAt: null,
        kind: "INCOME",
        name: { equals: name, mode: "insensitive" },
        OR: [{ propertyId: null }, { propertyId: input.propertyId }],
      },
      orderBy: [{ propertyId: "desc" }, { sortOrder: "asc" }],
    });

    if (!category) {
      const maxSort = await prisma.ledgerCategory.aggregate({
        where: {
          organizationId: input.organizationId,
          kind: "INCOME",
          OR: [{ propertyId: null }, { propertyId: input.propertyId }],
        },
        _max: { sortOrder: true },
      });
      category = await prisma.ledgerCategory.create({
        data: {
          organizationId: input.organizationId,
          propertyId: input.propertyId,
          name,
          kind: "INCOME",
          sortOrder: (maxSort._max.sortOrder ?? 40) + 10,
          isSystemDefault: false,
        },
      });
    }

    for (let month = startMonth; month <= 12; month += 1) {
      await setWorksheetDesiredTotal({
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        categoryId: category.id,
        year,
        month,
        desiredCents: source.monthlyCents,
        userId: input.userId,
      });
      seeded += 1;
    }
  }

  return { seeded };
}

export async function createLedgerEntry(input: {
  organizationId: string;
  propertyId: string | null;
  entryDate: Date;
  payee?: string;
  referenceNumber?: string;
  description?: string;
  notes?: string;
  source?: Prisma.Enumerable<never> | string;
  createdById: string;
  splits: Array<{ categoryId: string; amountCents: Cents; memo?: string }>;
}) {
  if (!input.splits.length) throw new Error("Add at least one category amount.");
  return prisma.ledgerEntry.create({
    data: {
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      entryDate: input.entryDate,
      payee: input.payee || null,
      referenceNumber: input.referenceNumber || null,
      description: input.description || null,
      notes: input.notes || null,
      source: (input.source as "MANUAL") || "MANUAL",
      createdById: input.createdById,
      splits: {
        create: input.splits.map((s) => ({
          categoryId: s.categoryId,
          amountCents: s.amountCents,
          memo: s.memo || null,
        })),
      },
    },
    include: { splits: { include: { category: true } } },
  });
}

export async function listLedgerEntries(input: {
  organizationId: string;
  propertyId?: string | null;
  start?: Date;
  end?: Date;
  includeVoided?: boolean;
  q?: string;
}) {
  return prisma.ledgerEntry.findMany({
    where: {
      organizationId: input.organizationId,
      ...(input.propertyId !== undefined ? { propertyId: input.propertyId } : {}),
      ...(input.includeVoided ? {} : { voidedAt: null }),
      ...(input.start || input.end
        ? {
            entryDate: {
              ...(input.start ? { gte: input.start } : {}),
              ...(input.end ? { lte: input.end } : {}),
            },
          }
        : {}),
      ...(input.q
        ? {
            OR: [
              { payee: { contains: input.q, mode: "insensitive" } },
              { description: { contains: input.q, mode: "insensitive" } },
              { notes: { contains: input.q, mode: "insensitive" } },
              { referenceNumber: { contains: input.q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: {
      splits: { include: { category: true } },
      property: { select: { id: true, nickname: true } },
    },
    orderBy: [{ entryDate: "desc" }, { createdAt: "desc" }],
  });
}

export async function buildPortfolioYearComparison(input: {
  organizationId: string;
  year: number;
  propertyIds: string[];
}) {
  const worksheets = await Promise.all(
    input.propertyIds.map(async (propertyId) => ({
      propertyId,
      sheet: await buildPropertyYearWorksheet({
        organizationId: input.organizationId,
        propertyId,
        year: input.year,
      }),
    })),
  );

  const shared = await buildPropertyYearWorksheet({
    organizationId: input.organizationId,
    propertyId: null,
    year: input.year,
  });

  return { year: input.year, worksheets, shared };
}

export type { CategoryMonthCell, LedgerCategoryKind };
export { monthKey, computePeriodTotals };
