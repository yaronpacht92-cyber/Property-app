-- Remove dedicated property profile photo field (photo areas removed from the app).
ALTER TABLE "Property" DROP COLUMN IF EXISTS "photoDocumentId";
