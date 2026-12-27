import { prisma } from "@/lib/db";

let ensured = false;

/**
 * Ensure the PropertyHomeSystem table exists (save path only).
 * Do not call this during property page render — DDL over a pooled Neon
 * connection can fail and disturb the request.
 */
export async function ensurePropertyHomeSystemTable() {
  if (ensured) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "PropertyHomeSystem" (
      "id" UUID NOT NULL,
      "propertyId" UUID NOT NULL,
      "systemKey" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "installYear" INTEGER,
      "ageSource" TEXT,
      "inspectionYear" INTEGER,
      "estimatedAgeBand" TEXT,
      "sortOrder" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "PropertyHomeSystem_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PropertyHomeSystem" ADD COLUMN IF NOT EXISTS "ageSource" TEXT
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PropertyHomeSystem" ADD COLUMN IF NOT EXISTS "inspectionYear" INTEGER
  `);
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "PropertyHomeSystem" ADD COLUMN IF NOT EXISTS "estimatedAgeBand" TEXT
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "PropertyHomeSystem_propertyId_systemKey_key"
      ON "PropertyHomeSystem"("propertyId", "systemKey")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "PropertyHomeSystem_propertyId_idx"
      ON "PropertyHomeSystem"("propertyId")
  `);
  try {
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "PropertyHomeSystem"
        ADD CONSTRAINT "PropertyHomeSystem_propertyId_fkey"
        FOREIGN KEY ("propertyId") REFERENCES "Property"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
    `);
  } catch {
    // Constraint already present — fine.
  }
  ensured = true;
}
