import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requirePermission, assertPropertyAccess } from "@/lib/session";
import { PERMISSIONS } from "@/lib/permissions";
import { BackLink } from "@/components/layout/back-link";
import { EditPropertyForm } from "@/components/properties/edit-property-form";
import { formatOwnershipEin } from "@/lib/ownership-ein";
import { PROFILE_NOTE_PREFIX } from "@/lib/accounting/property-profile-sync";

export default async function EditPropertyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePermission(PERMISSIONS.PROPERTIES_WRITE);
  const { id } = await params;
  const access = await assertPropertyAccess(
    id,
    session.user.organizationId,
    session.user.id,
    session.user.roleKey,
  );
  if (!access) notFound();

  const year = new Date().getFullYear();

  const [property, entities, additionalIncomeRows] = await Promise.all([
    prisma.property.findFirst({
      where: { id, organizationId: session.user.organizationId, deletedAt: null },
      include: {
        owners: { where: { deletedAt: null }, orderBy: { createdAt: "asc" } },
        contacts: {
          where: { role: { in: ["TENANT", "PROPERTY_MANAGER"] } },
          include: { contact: true },
        },
        valuations: { orderBy: { createdAt: "desc" }, take: 1 },
        taxRecords: { orderBy: { createdAt: "desc" }, take: 1 },
        insurancePolicies: {
          where: { deletedAt: null },
          orderBy: { updatedAt: "desc" },
          take: 1,
        },
      },
    }),
    prisma.ownershipEntity.findMany({
      where: { organizationId: session.user.organizationId, deletedAt: null },
      orderBy: { name: "asc" },
    }),
    prisma.monthlyWorksheetAdjustment.findMany({
      where: {
        propertyId: id,
        year,
        month: 1,
        notes: { startsWith: `${PROFILE_NOTE_PREFIX}additionalIncome:` },
      },
      include: { category: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  if (!property) notFound();

  const tenant = property.contacts.find((c) => c.role === "TENANT")?.contact;
  const manager = property.contacts.find((c) => c.role === "PROPERTY_MANAGER")?.contact;
  const valuation = property.valuations[0];
  const tax = property.taxRecords[0];
  const insurance = property.insurancePolicies[0];

  const additionalIncome = additionalIncomeRows.map((row) => {
    const cents = row.adjustmentCents < BigInt(0) ? -row.adjustmentCents : row.adjustmentCents;
    const dollars = Number(cents) / 100;
    return {
      name: row.category.name,
      monthlyAmount: Number.isFinite(dollars) ? String(dollars) : "",
    };
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6 animate-fade-up">
      <BackLink href={`/properties/${id}`} label="Back to Property" />
      <div>
        <h1 className="text-4xl font-semibold">Edit Property</h1>
        <p className="mt-2 text-lg text-[var(--muted-foreground)]">
          Update the same details available when adding a property — address, ownership, tenant,
          rent, taxes, insurance, and more.
        </p>
      </div>
      <EditPropertyForm
        property={{
          id: property.id,
          nickname: property.nickname,
          streetAddress: property.streetAddress,
          city: property.city,
          state: property.state,
          zipCode: property.zipCode,
          propertyType: property.propertyType,
          dateAcquired: property.dateAcquired
            ? property.dateAcquired.toISOString().slice(0, 10)
            : "",
          purchasePrice: property.purchasePrice?.toString() || "",
          ownershipEntityId: property.ownershipEntityId,
          monthlyRent: property.monthlyRent?.toString() || "",
          leaseLengthMonths: property.leaseLengthMonths?.toString() || "",
          leaseExpiresAt: property.leaseExpiresAt
            ? property.leaseExpiresAt.toISOString().slice(0, 10)
            : "",
          monthlyManagementFee: property.monthlyManagementFee?.toString() || "",
          otherMonthlyExpenses: property.otherMonthlyExpenses?.toString() || "",
          estimatedValue: valuation?.estimatedValue?.toString() || "",
          assessedValue: tax?.assessedValue?.toString() || "",
          annualTaxes: tax?.annualTax?.toString() || "",
          bedrooms: property.bedrooms?.toString() || "",
          bathrooms: property.bathrooms?.toString() || "",
          squareFootage: property.squareFootage?.toString() || "",
          lotSizeSqFt: property.lotSizeSqFt?.toString() || "",
          yearBuilt: property.yearBuilt?.toString() || "",
          owners: property.owners.map((owner) => ({
            name: owner.name,
            email: owner.email || "",
            phone: owner.phone || "",
            ownershipPercent: owner.ownershipPercent?.toString() || "",
          })),
          tenant: {
            name: tenant?.name || "",
            phone: tenant?.phone || "",
            email: tenant?.email || "",
            notes: tenant?.notes || "",
          },
          manager: {
            name: manager?.name || "",
            company: manager?.company || "",
            phone: manager?.phone || "",
            email: manager?.email || "",
          },
          insurance: {
            policyId: insurance?.id || "",
            carrier: insurance?.carrier || "",
            policyNumber: insurance?.policyNumber || "",
            premium: insurance?.premium?.toString() || "",
            renewalDate: insurance?.renewalDate
              ? insurance.renewalDate.toISOString().slice(0, 10)
              : "",
          },
          additionalIncome: additionalIncome.length
            ? additionalIncome
            : [{ name: "", monthlyAmount: "" }],
        }}
        ownershipEntities={entities.map((entity) => ({
          id: entity.id,
          name: entity.name,
          entityType: entity.entityType,
          ein: formatOwnershipEin(entity.taxIdEnc),
        }))}
      />
    </div>
  );
}
