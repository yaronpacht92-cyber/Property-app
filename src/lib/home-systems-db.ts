import { prisma } from "@/lib/db";

let ensured = false;

/**
 * Ensure the PropertyHomeSystem table exists.
 * Production can ship code before migrate lands on the runtime DB; create-if-missing
 * keeps property detail pages from crashing while migrations catch up.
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
      "sortOrder" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL,
      CONSTRAINT "PropertyHomeSystem_pkey" PRIMARY KEY ("id")
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "PropertyHomeSystem_propertyId_systemKey_key"
      ON "PropertyHomeSystem"("propertyId", "systemKey")
  `);
  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "PropertyHomeSystem_propertyId_idx"
      ON "PropertyHomeSystem"("propertyId")
  `);
  // FK may already exist from the Prisma migration; ignore duplicate errors.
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

export async function listPropertyHomeSystems(propertyId: string) {
  await ensurePropertyHomeSystemTable();
  return prisma.propertyHomeSystem.findMany({
    where: { propertyId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}
