-- Built-in ledger accounting (replaces Quicken file-import tables).
-- Migrates existing FinancialTransactionReference rows before dropping Quicken models.

CREATE TYPE "LedgerCategoryKind" AS ENUM ('INCOME', 'OPERATING_EXPENSE', 'OTHER_PNL_EXPENSE', 'NON_PNL_CASH');
CREATE TYPE "LedgerEntrySource" AS ENUM ('MANUAL', 'WORKSHEET', 'MAINTENANCE_LINK', 'MIGRATED_QUICKEN', 'RECURRING');

CREATE TABLE "LedgerCategory" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID,
    "parentId" UUID,
    "mapsToCategoryId" UUID,
    "name" TEXT NOT NULL,
    "kind" "LedgerCategoryKind" NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isSystemDefault" BOOLEAN NOT NULL DEFAULT false,
    "hiddenByDefault" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LedgerCategory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LedgerEntry" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID,
    "entryDate" DATE NOT NULL,
    "payee" TEXT,
    "referenceNumber" TEXT,
    "description" TEXT,
    "notes" TEXT,
    "source" "LedgerEntrySource" NOT NULL DEFAULT 'MANUAL',
    "voidedAt" TIMESTAMP(3),
    "attachmentDocumentId" UUID,
    "maintenanceRecordId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LedgerSplit" (
    "id" UUID NOT NULL,
    "entryId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "memo" TEXT,
    CONSTRAINT "LedgerSplit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MonthlyWorksheetAdjustment" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "propertyId" UUID,
    "categoryId" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "adjustmentCents" BIGINT NOT NULL DEFAULT 0,
    "notes" TEXT,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MonthlyWorksheetAdjustment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LedgerCategory_organizationId_propertyId_kind_sortOrder_idx" ON "LedgerCategory"("organizationId", "propertyId", "kind", "sortOrder");
CREATE INDEX "LedgerCategory_organizationId_archivedAt_idx" ON "LedgerCategory"("organizationId", "archivedAt");
CREATE INDEX "LedgerEntry_organizationId_propertyId_entryDate_idx" ON "LedgerEntry"("organizationId", "propertyId", "entryDate");
CREATE INDEX "LedgerEntry_organizationId_entryDate_idx" ON "LedgerEntry"("organizationId", "entryDate");
CREATE INDEX "LedgerEntry_organizationId_voidedAt_idx" ON "LedgerEntry"("organizationId", "voidedAt");
CREATE INDEX "LedgerSplit_categoryId_idx" ON "LedgerSplit"("categoryId");
CREATE INDEX "LedgerSplit_entryId_idx" ON "LedgerSplit"("entryId");
CREATE UNIQUE INDEX "MonthlyWorksheetAdjustment_organizationId_propertyId_categoryId_year_month_key" ON "MonthlyWorksheetAdjustment"("organizationId", "propertyId", "categoryId", "year", "month");
CREATE INDEX "MonthlyWorksheetAdjustment_organizationId_year_month_idx" ON "MonthlyWorksheetAdjustment"("organizationId", "year", "month");

ALTER TABLE "LedgerCategory" ADD CONSTRAINT "LedgerCategory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LedgerCategory" ADD CONSTRAINT "LedgerCategory_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LedgerCategory" ADD CONSTRAINT "LedgerCategory_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "LedgerCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LedgerCategory" ADD CONSTRAINT "LedgerCategory_mapsToCategoryId_fkey" FOREIGN KEY ("mapsToCategoryId") REFERENCES "LedgerCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_attachmentDocumentId_fkey" FOREIGN KEY ("attachmentDocumentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LedgerSplit" ADD CONSTRAINT "LedgerSplit_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "LedgerEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LedgerSplit" ADD CONSTRAINT "LedgerSplit_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "LedgerCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MonthlyWorksheetAdjustment" ADD CONSTRAINT "MonthlyWorksheetAdjustment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MonthlyWorksheetAdjustment" ADD CONSTRAINT "MonthlyWorksheetAdjustment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MonthlyWorksheetAdjustment" ADD CONSTRAINT "MonthlyWorksheetAdjustment_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "LedgerCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Migrate Quicken imports into the ledger (preserve history).
DO $$
DECLARE
  org RECORD;
  cat_id UUID;
  entry_id UUID;
  txn RECORD;
BEGIN
  FOR org IN SELECT DISTINCT "organizationId" FROM "FinancialTransactionReference" LOOP
    cat_id := gen_random_uuid();
    INSERT INTO "LedgerCategory" ("id", "organizationId", "name", "kind", "sortOrder", "isSystemDefault", "updatedAt")
    VALUES (cat_id, org."organizationId", 'Imported (Quicken)', 'OTHER_PNL_EXPENSE', 900, false, CURRENT_TIMESTAMP)
    ON CONFLICT DO NOTHING;

    -- Re-fetch if insert raced; ensure we have a category id for this org
    SELECT "id" INTO cat_id FROM "LedgerCategory"
      WHERE "organizationId" = org."organizationId" AND "name" = 'Imported (Quicken)'
      LIMIT 1;

    FOR txn IN
      SELECT * FROM "FinancialTransactionReference" WHERE "organizationId" = org."organizationId"
    LOOP
      entry_id := gen_random_uuid();
      INSERT INTO "LedgerEntry" (
        "id", "organizationId", "propertyId", "entryDate", "description", "notes", "source", "updatedAt"
      ) VALUES (
        entry_id,
        txn."organizationId",
        txn."propertyId",
        txn."txnDate"::date,
        COALESCE(txn."category", 'Imported transaction'),
        txn."memo",
        'MIGRATED_QUICKEN',
        CURRENT_TIMESTAMP
      );
      INSERT INTO "LedgerSplit" ("id", "entryId", "categoryId", "amountCents", "memo")
      VALUES (
        gen_random_uuid(),
        entry_id,
        cat_id,
        ROUND(txn."amount" * 100)::bigint,
        txn."externalTxnId"
      );
    END LOOP;
  END LOOP;
END $$;

DROP TABLE IF EXISTS "FinancialTransactionReference";
DROP TABLE IF EXISTS "AccountingPropertyMapping";
DROP TABLE IF EXISTS "AccountingConnection";

DROP TYPE IF EXISTS "AccountingProvider";
DROP TYPE IF EXISTS "AccountingMappingType";
