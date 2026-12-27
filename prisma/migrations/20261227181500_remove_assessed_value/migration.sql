-- Drop assessed value; estimated market value remains on PropertyValuation.
ALTER TABLE "PropertyTaxRecord" DROP COLUMN IF EXISTS "assessedValue";
