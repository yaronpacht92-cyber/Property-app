-- Home systems install-year inventory per property (roof, AC, furnace, water heater, custom).
CREATE TABLE "PropertyHomeSystem" (
    "id" UUID NOT NULL,
    "propertyId" UUID NOT NULL,
    "systemKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "installYear" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropertyHomeSystem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PropertyHomeSystem_propertyId_systemKey_key" ON "PropertyHomeSystem"("propertyId", "systemKey");

CREATE INDEX "PropertyHomeSystem_propertyId_idx" ON "PropertyHomeSystem"("propertyId");

ALTER TABLE "PropertyHomeSystem" ADD CONSTRAINT "PropertyHomeSystem_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
