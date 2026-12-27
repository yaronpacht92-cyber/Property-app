import { prisma } from "@/lib/db";
import {
  DEFAULT_INCOME_CATEGORY_NAMES,
  DEFAULT_LEDGER_CATEGORIES,
} from "@/lib/accounting/defaults";
import type { Cents } from "@/lib/accounting/money";
import { monthKey, computePeriodTotals, type CategoryMonthCell } from "@/lib/accounting/calc";
import {
  PROFILE_NOTE_PREFIX,
  buildProfileLedgerLines,
  isManualNote,
  isProfileNote,
  profileNote,
  signedMonthlyCentsForLine,
  type ProfileMoney,
} from "@/lib/accounting/property-profile-sync";
import {
  dedupeCategoriesByNameKind,
  isHiddenWorksheetCategory,
} from "@/lib/accounting/category-cleanup";
import type { LedgerCategory, LedgerCategoryKind } from "@prisma/client";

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
  } else {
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
          DEFAULT_LEDGER_CATEGORIES.some(
            (seed) => seed.name.toLowerCase() === c.name.toLowerCase(),
          ),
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

  await cleanupWorksheetCategories(organizationId);
}

/**
 * Archive Quicken import categories and consolidate duplicate name+kind rows
 * (e.g. multiple "Pet fees") onto one canonical category.
 */
export async function cleanupWorksheetCategories(organizationId: string) {
  const active = await prisma.ledgerCategory.findMany({
    where: { organizationId, archivedAt: null },
    select: {
      id: true,
      name: true,
      kind: true,
      propertyId: true,
      isSystemDefault: true,
      createdAt: true,
    },
  });

  const hideIds = active.filter((c) => isHiddenWorksheetCategory(c.name)).map((c) => c.id);
  if (hideIds.length) {
    await prisma.ledgerCategory.updateMany({
      where: { id: { in: hideIds } },
      data: { archivedAt: new Date(), hiddenByDefault: true },
    });
  }

  const remaining = active.filter((c) => !hideIds.includes(c.id));
  const { duplicates } = dedupeCategoriesByNameKind(remaining);

  for (const { canonical, extras } of duplicates) {
    for (const extra of extras) {
      await reassignCategoryReferences({
        organizationId,
        fromCategoryId: extra.id,
        toCategoryId: canonical.id,
      });
      await prisma.ledgerCategory.update({
        where: { id: extra.id },
        data: {
          archivedAt: new Date(),
          mapsToCategoryId: canonical.id,
          hiddenByDefault: true,
        },
      });
    }
  }
}

async function reassignCategoryReferences(input: {
  organizationId: string;
  fromCategoryId: string;
  toCategoryId: string;
}) {
  if (input.fromCategoryId === input.toCategoryId) return;

  await prisma.ledgerSplit.updateMany({
    where: { categoryId: input.fromCategoryId },
    data: { categoryId: input.toCategoryId },
  });

  const adjustments = await prisma.monthlyWorksheetAdjustment.findMany({
    where: {
      organizationId: input.organizationId,
      categoryId: input.fromCategoryId,
    },
  });

  for (const adj of adjustments) {
    const existing = await prisma.monthlyWorksheetAdjustment.findFirst({
      where: {
        organizationId: adj.organizationId,
        propertyId: adj.propertyId,
        categoryId: input.toCategoryId,
        year: adj.year,
        month: adj.month,
      },
    });
    if (existing) {
      await prisma.monthlyWorksheetAdjustment.update({
        where: { id: existing.id },
        data: { adjustmentCents: existing.adjustmentCents + adj.adjustmentCents },
      });
      await prisma.monthlyWorksheetAdjustment.delete({ where: { id: adj.id } });
    } else {
      await prisma.monthlyWorksheetAdjustment.update({
        where: { id: adj.id },
        data: { categoryId: input.toCategoryId },
      });
    }
  }
}

function filterWorksheetCategories(categories: LedgerCategory[]) {
  const withoutHidden = categories.filter((c) => !isHiddenWorksheetCategory(c.name));
  return dedupeCategoriesByNameKind(withoutHidden).visible;
}

export async function listCategoriesForProperty(organizationId: string, propertyId: string) {
  await ensureDefaultCategories(organizationId);
  const categories = await prisma.ledgerCategory.findMany({
    where: {
      organizationId,
      archivedAt: null,
      OR: [{ propertyId: null }, { propertyId }],
    },
    orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
  return filterWorksheetCategories(categories);
}

export async function listPortfolioCategories(organizationId: string) {
  await ensureDefaultCategories(organizationId);
  const categories = await prisma.ledgerCategory.findMany({
    where: { organizationId, archivedAt: null },
    orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
  return filterWorksheetCategories(categories);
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
  /** Skip profile→worksheet sync (tests / nested calls). */
  skipProfileSync?: boolean;
}) {
  // Keep P&L in sync with property profile fields for existing + updated properties.
  if (input.propertyId && !input.skipProfileSync) {
    await syncPropertyProfileToWorksheet({
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      year: input.year,
    });
  }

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
  userId: string | null;
  /** When set, stored on the adjustment (profile sync vs manual). */
  notes?: string | null;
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
  const notes = input.notes === undefined ? undefined : input.notes;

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
    if (adjustmentCents === BigInt(0) && transactionCents === BigInt(0)) {
      await prisma.monthlyWorksheetAdjustment.delete({ where: { id: existing.id } });
    } else {
      await prisma.monthlyWorksheetAdjustment.update({
        where: { id: existing.id },
        data: {
          adjustmentCents,
          updatedById: input.userId,
          ...(notes !== undefined ? { notes } : {}),
        },
      });
    }
  } else if (adjustmentCents !== BigInt(0)) {
    await prisma.monthlyWorksheetAdjustment.create({
      data: {
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        categoryId: input.categoryId,
        year: input.year,
        month: input.month,
        adjustmentCents,
        notes: notes ?? null,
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

async function resolveCategoryForProfileLine(input: {
  organizationId: string;
  propertyId: string;
  name: string;
  kind: LedgerCategoryKind;
}) {
  const defaultSeed = DEFAULT_LEDGER_CATEGORIES.find(
    (seed) =>
      seed.kind === input.kind && seed.name.toLowerCase() === input.name.trim().toLowerCase(),
  );

  // Starter categories (Pet fees, Late fees, etc.) must stay org-wide so worksheets
  // never show a property-scoped duplicate alongside the default row.
  if (defaultSeed) {
    let category = await prisma.ledgerCategory.findFirst({
      where: {
        organizationId: input.organizationId,
        propertyId: null,
        archivedAt: null,
        kind: input.kind,
        name: { equals: defaultSeed.name, mode: "insensitive" },
      },
      orderBy: [{ isSystemDefault: "desc" }, { createdAt: "asc" }],
    });
    if (!category) {
      category = await prisma.ledgerCategory.create({
        data: {
          organizationId: input.organizationId,
          propertyId: null,
          name: defaultSeed.name,
          kind: defaultSeed.kind,
          sortOrder: defaultSeed.sortOrder,
          isSystemDefault: true,
        },
      });
    }
    return category;
  }

  let category = await prisma.ledgerCategory.findFirst({
    where: {
      organizationId: input.organizationId,
      archivedAt: null,
      kind: input.kind,
      name: { equals: input.name, mode: "insensitive" },
      OR: [{ propertyId: null }, { propertyId: input.propertyId }],
    },
    // Prefer org-wide shared categories before creating property-scoped ones.
    orderBy: [{ propertyId: "asc" }, { sortOrder: "asc" }],
  });

  if (!category) {
    const maxSort = await prisma.ledgerCategory.aggregate({
      where: {
        organizationId: input.organizationId,
        kind: input.kind,
        OR: [{ propertyId: null }, { propertyId: input.propertyId }],
      },
      _max: { sortOrder: true },
    });
    category = await prisma.ledgerCategory.create({
      data: {
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        name: input.name.trim(),
        kind: input.kind,
        sortOrder: (maxSort._max.sortOrder ?? 40) + 10,
        isSystemDefault: false,
      },
    });
  }

  return category;
}

/**
 * Push property profile financial fields onto the P&L worksheet for a calendar year.
 * Does not overwrite cells the user marked as manual. Legacy null-note cells on
 * profile-managed categories are adopted so existing properties backfill correctly.
 */
export async function syncPropertyProfileToWorksheet(input: {
  organizationId: string;
  propertyId: string;
  year: number;
  userId?: string | null;
  additionalIncome?: Array<{ name: string; monthlyAmount: ProfileMoney }>;
}) {
  const property = await prisma.property.findFirst({
    where: {
      id: input.propertyId,
      organizationId: input.organizationId,
      deletedAt: null,
    },
    include: {
      taxRecords: { orderBy: { createdAt: "desc" }, take: 1 },
      insurancePolicies: { where: { deletedAt: null } },
      mortgages: { take: 5 },
    },
  });
  if (!property) return { synced: 0, skippedManual: 0 };

  const annualInsurancePremium = property.insurancePolicies.reduce((sum, policy) => {
    if (policy.premium == null) return sum;
    const n = Number(policy.premium.toString());
    return Number.isFinite(n) ? sum + n : sum;
  }, 0);

  const mortgagePayment = property.mortgages
    .map((m) => (m.monthlyPayment == null ? 0 : Number(m.monthlyPayment.toString())))
    .filter((n) => Number.isFinite(n) && n > 0)
    .reduce((s, n) => s + n, 0);

  const lines = buildProfileLedgerLines({
    monthlyRent: property.monthlyRent,
    monthlyManagementFee: property.monthlyManagementFee,
    otherMonthlyExpenses: property.otherMonthlyExpenses,
    annualTax: property.taxRecords[0]?.annualTax,
    annualInsurancePremium: annualInsurancePremium || null,
    mortgageMonthlyPayment: mortgagePayment || null,
    // undefined = leave previously seeded additional-income rows alone
    additionalIncome: input.additionalIncome,
  });

  await ensureDefaultCategories(input.organizationId);

  const activeKeys = new Set(lines.map((l) => profileNote(l.profileKey)));
  const manageAdditionalIncome = input.additionalIncome !== undefined;
  let synced = 0;
  let skippedManual = 0;

  for (const line of lines) {
    const category = await resolveCategoryForProfileLine({
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      name: line.categoryName,
      kind: line.kind,
    });
    const months = signedMonthlyCentsForLine(line);
    const note = profileNote(line.profileKey);

    for (let month = 1; month <= 12; month += 1) {
      const existing = await prisma.monthlyWorksheetAdjustment.findFirst({
        where: {
          organizationId: input.organizationId,
          propertyId: input.propertyId,
          categoryId: category.id,
          year: input.year,
          month,
        },
      });

      if (existing && isManualNote(existing.notes)) {
        skippedManual += 1;
        continue;
      }

      // Adopt legacy null-note cells and refresh profile-tagged cells.
      if (existing && existing.notes && !isProfileNote(existing.notes) && !isManualNote(existing.notes)) {
        skippedManual += 1;
        continue;
      }

      await setWorksheetDesiredTotal({
        organizationId: input.organizationId,
        propertyId: input.propertyId,
        categoryId: category.id,
        year: input.year,
        month,
        desiredCents: months[month - 1],
        userId: input.userId ?? null,
        notes: note,
      });
      synced += 1;
    }
  }

  // Clear stale profile-tagged cells whose profile field was removed (value cleared).
  const stale = await prisma.monthlyWorksheetAdjustment.findMany({
    where: {
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      year: input.year,
      notes: { startsWith: PROFILE_NOTE_PREFIX },
    },
  });
  const additionalPrefix = profileNote("additionalIncome:");
  for (const row of stale) {
    if (row.notes && activeKeys.has(row.notes)) continue;
    // Preserve create-time additional income unless this sync explicitly manages it.
    if (!manageAdditionalIncome && row.notes?.startsWith(additionalPrefix)) continue;
    await prisma.monthlyWorksheetAdjustment.delete({ where: { id: row.id } });
  }

  return { synced, skippedManual };
}

/**
 * Seed / refresh profile-driven worksheet amounts for the given year.
 * Prefer this over income-only seeding so expenses sync too.
 */
export async function seedPropertyMonthlyIncome(input: {
  organizationId: string;
  propertyId: string;
  userId: string;
  sources: Array<{ name: string; monthlyCents: Cents }>;
  year?: number;
  startMonth?: number;
}) {
  const year = input.year ?? new Date().getUTCFullYear();
  return syncPropertyProfileToWorksheet({
    organizationId: input.organizationId,
    propertyId: input.propertyId,
    year,
    userId: input.userId,
    additionalIncome: input.sources
      .filter((s) => s.name.trim().toLowerCase() !== "rental income")
      .map((s) => ({
        name: s.name,
        monthlyAmount: (Number(s.monthlyCents) / 100).toFixed(2),
      })),
  });
}

export async function createLedgerEntry(input: {
  organizationId: string;
  propertyId: string | null;
  entryDate: Date;
  payee?: string;
  referenceNumber?: string;
  description?: string;
  notes?: string;
  source?: "MANUAL" | "WORKSHEET" | "MAINTENANCE_LINK" | "MIGRATED_QUICKEN" | "RECURRING";
  maintenanceRecordId?: string;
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
      source: input.source || "MANUAL",
      maintenanceRecordId: input.maintenanceRecordId || null,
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
  // Build each property independently so one worksheet failure cannot drop
  // the rest of the portfolio from the comparison grid.
  const worksheets = await Promise.all(
    input.propertyIds.map(async (propertyId) => {
      try {
        const sheet = await buildPropertyYearWorksheet({
          organizationId: input.organizationId,
          propertyId,
          year: input.year,
        });
        return { propertyId, sheet };
      } catch (error) {
        console.error("portfolio_property_worksheet_failed", { propertyId, year: input.year, error });
        try {
          const sheet = await buildPropertyYearWorksheet({
            organizationId: input.organizationId,
            propertyId,
            year: input.year,
            skipProfileSync: true,
          });
          return { propertyId, sheet };
        } catch (retryError) {
          console.error("portfolio_property_worksheet_retry_failed", {
            propertyId,
            year: input.year,
            error: retryError,
          });
          const months = Array.from({ length: 12 }, (_, i) => i + 1);
          const zeroTotals = computePeriodTotals([]);
          return {
            propertyId,
            sheet: {
              year: input.year,
              months,
              rows: [],
              totals: zeroTotals,
              monthlyTotals: months.map(() => zeroTotals),
            },
          };
        }
      }
    }),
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
