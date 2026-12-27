-- Roof-only estimated age from inspection (exact install year remains available).
ALTER TABLE "PropertyHomeSystem" ADD COLUMN IF NOT EXISTS "ageSource" TEXT;
ALTER TABLE "PropertyHomeSystem" ADD COLUMN IF NOT EXISTS "inspectionYear" INTEGER;
ALTER TABLE "PropertyHomeSystem" ADD COLUMN IF NOT EXISTS "estimatedAgeBand" TEXT;
