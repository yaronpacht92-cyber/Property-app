-- Drop unused tax jurisdiction field from property tax records.
ALTER TABLE "PropertyTaxRecord" DROP COLUMN IF EXISTS "jurisdiction";
