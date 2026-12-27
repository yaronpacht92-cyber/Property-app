"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { LedgerCategoryKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePermission, assertPropertyAccess } from "@/lib/session";
import { PERMISSIONS } from "@/lib/permissions";
import { writeAuditLog } from "@/lib/audit";
import { dollarsToCents } from "@/lib/accounting/money";
import { toSignedCentsForKind } from "@/lib/accounting/calc";
import { MANUAL_NOTE } from "@/lib/accounting/property-profile-sync";
import {
  createLedgerEntry,
  ensureDefaultCategories,
  listCategoriesForProperty,
  listLedgerEntries,
  setWorksheetDesiredTotal,
} from "@/services/ledger";

async function requireFinancialWrite() {
  return requirePermission([PERMISSIONS.FINANCIALS_READ, PERMISSIONS.FINANCIALS_WRITE]);
}

export async function ensureLedgerDefaultsAction() {
  const session = await requirePermission(PERMISSIONS.FINANCIALS_READ);
  await ensureDefaultCategories(session.user.organizationId);
  return { ok: true };
}

export async function saveWorksheetCellAction(formData: FormData) {
  const session = await requireFinancialWrite();
  const propertyIdRaw = String(formData.get("propertyId") ?? "");
  const propertyId = propertyIdRaw === "shared" || propertyIdRaw === "" ? null : propertyIdRaw;
  const categoryId = String(formData.get("categoryId") ?? "");
  const year = Number(formData.get("year"));
  const month = Number(formData.get("month"));
  const clear = String(formData.get("clear") ?? "") === "1";
  const amountRaw = String(formData.get("amount") ?? "");

  if (!categoryId || !year || month < 1 || month > 12) {
    return { error: "Please choose a category and month." };
  }

  if (propertyId) {
    const access = await assertPropertyAccess(
      propertyId,
      session.user.organizationId,
      session.user.id,
      session.user.roleKey,
    );
    if (!access) return { error: "You cannot edit that property." };
  }

  const category = await prisma.ledgerCategory.findFirst({
    where: {
      id: categoryId,
      organizationId: session.user.organizationId,
      OR: propertyId
        ? [{ propertyId: null }, { propertyId }]
        : [{ propertyId: null }],
    },
  });
  if (!category) return { error: "Category not found." };

  let desiredCents = null as bigint | null;
  if (!clear) {
    if (amountRaw.trim() === "") {
      desiredCents = null;
    } else {
      desiredCents = toSignedCentsForKind(category.kind, amountRaw);
      if (desiredCents === null) return { error: "Enter a valid dollar amount." };
    }
  }

  const result = await setWorksheetDesiredTotal({
    organizationId: session.user.organizationId,
    propertyId,
    categoryId,
    year,
    month,
    desiredCents: clear ? null : desiredCents,
    userId: session.user.id,
    // Manual cell edits must not be overwritten by property-profile sync.
    notes: clear ? null : MANUAL_NOTE,
  });

  await writeAuditLog({
    organizationId: session.user.organizationId,
    actorUserId: session.user.id,
    action: "ledger.worksheet_saved",
    entityType: "MonthlyWorksheetAdjustment",
    entityId: propertyId || session.user.organizationId,
    summary: `Updated ${category.name} for ${year}-${String(month).padStart(2, "0")}`,
  });

  if (propertyId) {
    revalidatePath(`/properties/${propertyId}`);
  }
  revalidatePath("/financials");
  return {
    success: "Saved.",
    transactionCents: result.transactionCents.toString(),
    adjustmentCents: result.adjustmentCents.toString(),
    totalCents: result.totalCents.toString(),
  };
}

const entrySchema = z.object({
  propertyId: z.string().optional(),
  entryDate: z.string().min(4),
  payee: z.string().optional(),
  referenceNumber: z.string().optional(),
  description: z.string().optional(),
  notes: z.string().optional(),
  categoryId: z.string().uuid(),
  amount: z.string().min(1),
});

export async function createLedgerEntryAction(formData: FormData) {
  const session = await requireFinancialWrite();
  const parsed = entrySchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { error: "Please fill in date, category, and amount." };

  const propertyIdRaw = parsed.data.propertyId || "";
  const propertyId =
    propertyIdRaw === "shared" || propertyIdRaw === "" ? null : propertyIdRaw;

  if (propertyId) {
    const access = await assertPropertyAccess(
      propertyId,
      session.user.organizationId,
      session.user.id,
      session.user.roleKey,
    );
    if (!access) return { error: "You cannot edit that property." };
  }

  const category = await prisma.ledgerCategory.findFirst({
    where: {
      id: parsed.data.categoryId,
      organizationId: session.user.organizationId,
    },
  });
  if (!category) return { error: "Category not found." };

  const amountCents = toSignedCentsForKind(category.kind, parsed.data.amount);
  if (amountCents === null) return { error: "Enter a valid dollar amount." };

  const entry = await createLedgerEntry({
    organizationId: session.user.organizationId,
    propertyId,
    entryDate: new Date(parsed.data.entryDate),
    payee: parsed.data.payee,
    referenceNumber: parsed.data.referenceNumber,
    description: parsed.data.description,
    notes: parsed.data.notes,
    createdById: session.user.id,
    splits: [{ categoryId: category.id, amountCents }],
  });

  await writeAuditLog({
    organizationId: session.user.organizationId,
    actorUserId: session.user.id,
    action: "ledger.entry_created",
    entityType: "LedgerEntry",
    entityId: entry.id,
    summary: `Added ledger entry for ${category.name}`,
  });

  if (propertyId) revalidatePath(`/properties/${propertyId}`);
  revalidatePath("/financials");
  return { success: "Transaction saved." };
}

export async function voidLedgerEntryAction(entryId: string) {
  const session = await requireFinancialWrite();
  const entry = await prisma.ledgerEntry.findFirst({
    where: { id: entryId, organizationId: session.user.organizationId },
  });
  if (!entry) return { error: "Transaction not found." };

  await prisma.ledgerEntry.update({
    where: { id: entryId },
    data: { voidedAt: new Date() },
  });

  await writeAuditLog({
    organizationId: session.user.organizationId,
    actorUserId: session.user.id,
    action: "ledger.entry_voided",
    entityType: "LedgerEntry",
    entityId: entryId,
    summary: "Voided ledger entry",
  });

  if (entry.propertyId) revalidatePath(`/properties/${entry.propertyId}`);
  revalidatePath("/financials");
  return { success: "Transaction voided." };
}

export async function createCategoryAction(formData: FormData) {
  const session = await requireFinancialWrite();
  const name = String(formData.get("name") ?? "").trim();
  const kind = String(formData.get("kind") ?? "") as LedgerCategoryKind;
  const propertyIdRaw = String(formData.get("propertyId") ?? "");
  const propertyId =
    propertyIdRaw === "" || propertyIdRaw === "portfolio" ? null : propertyIdRaw;

  if (!name) return { error: "Enter a category name." };
  if (!["INCOME", "OPERATING_EXPENSE", "OTHER_PNL_EXPENSE", "NON_PNL_CASH"].includes(kind)) {
    return { error: "Choose a category type." };
  }

  if (propertyId) {
    const access = await assertPropertyAccess(
      propertyId,
      session.user.organizationId,
      session.user.id,
      session.user.roleKey,
    );
    if (!access) return { error: "You cannot edit that property." };
  }

  const maxSort = await prisma.ledgerCategory.aggregate({
    where: { organizationId: session.user.organizationId, kind },
    _max: { sortOrder: true },
  });

  const existing = await prisma.ledgerCategory.findFirst({
    where: {
      organizationId: session.user.organizationId,
      archivedAt: null,
      kind,
      name: { equals: name, mode: "insensitive" },
      ...(propertyId
        ? { OR: [{ propertyId: null }, { propertyId }] }
        : { propertyId: null }),
    },
    orderBy: [{ propertyId: "asc" }, { isSystemDefault: "desc" }, { createdAt: "asc" }],
  });
  if (existing) {
    return {
      error: `A category named “${existing.name}” already exists. Use that row instead of adding another.`,
    };
  }

  const category = await prisma.ledgerCategory.create({
    data: {
      organizationId: session.user.organizationId,
      propertyId,
      name,
      kind,
      sortOrder: (maxSort._max.sortOrder ?? 0) + 10,
      isSystemDefault: false,
    },
  });

  await writeAuditLog({
    organizationId: session.user.organizationId,
    actorUserId: session.user.id,
    action: "ledger.category_created",
    entityType: "LedgerCategory",
    entityId: category.id,
    summary: `Created category ${name} (${kind})`,
  });

  if (propertyId) revalidatePath(`/properties/${propertyId}`);
  revalidatePath("/financials");
  return { success: "Category added.", categoryId: category.id };
}

export async function renameCategoryAction(formData: FormData) {
  const session = await requireFinancialWrite();
  const categoryId = String(formData.get("categoryId") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!categoryId || !name) return { error: "Enter a new name." };

  const category = await prisma.ledgerCategory.findFirst({
    where: { id: categoryId, organizationId: session.user.organizationId },
  });
  if (!category) return { error: "Category not found." };

  // Kind stays immutable — rename only.
  await prisma.ledgerCategory.update({
    where: { id: categoryId },
    data: { name },
  });

  revalidatePath("/financials");
  if (category.propertyId) revalidatePath(`/properties/${category.propertyId}`);
  return { success: "Category renamed." };
}

export async function archiveCategoryAction(categoryId: string) {
  const session = await requireFinancialWrite();
  const category = await prisma.ledgerCategory.findFirst({
    where: { id: categoryId, organizationId: session.user.organizationId },
  });
  if (!category) return { error: "Category not found." };

  await prisma.ledgerCategory.update({
    where: { id: categoryId },
    data: { archivedAt: new Date() },
  });

  revalidatePath("/financials");
  if (category.propertyId) revalidatePath(`/properties/${category.propertyId}`);
  return { success: "Category archived. Historical amounts stay in reports that already used it." };
}

export async function listPropertyCategoriesAction(propertyId: string) {
  const session = await requirePermission(PERMISSIONS.FINANCIALS_READ);
  return listCategoriesForProperty(session.user.organizationId, propertyId);
}

export async function listPropertyEntriesAction(propertyId: string, year: number) {
  const session = await requirePermission(PERMISSIONS.FINANCIALS_READ);
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year, 11, 31));
  return listLedgerEntries({
    organizationId: session.user.organizationId,
    propertyId,
    start,
    end,
  });
}

// silence unused import warning if tree-shaken oddly
void dollarsToCents;
