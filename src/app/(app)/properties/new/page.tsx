import { requirePermission } from "@/lib/session";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { BackLink } from "@/components/layout/back-link";
import { AddPropertyWizard } from "@/components/properties/add-property-wizard";
import { formatOwnershipEin } from "@/lib/ownership-ein";

export default async function NewPropertyPage() {
  const session = await requirePermission(PERMISSIONS.PROPERTIES_WRITE);

  if (!session.user.organizationId) {
    return (
      <div className="space-y-6 animate-fade-up">
        <BackLink href="/properties" label="Back to Properties" />
        <h1 className="text-4xl font-semibold">Add a Property</h1>
        <p className="text-xl text-[var(--muted-foreground)]">
          Your sign-in session is out of date. Please sign out and sign in again before adding a
          property.
        </p>
      </div>
    );
  }

  const entities = await prisma.ownershipEntity.findMany({
    where: { organizationId: session.user.organizationId, deletedAt: null },
    orderBy: { name: "asc" },
  });

  return (
    <div className="space-y-6 animate-fade-up">
      <BackLink href="/properties" label="Back to Properties" />
      <div>
        <h1 className="text-4xl font-semibold md:text-5xl">Add a Property</h1>
        <p className="mt-2 max-w-3xl text-xl text-[var(--muted-foreground)]">
          We will walk you through a few short steps. You can skip optional sections and finish them
          later.
        </p>
      </div>
      <AddPropertyWizard
        key={session.user.organizationId}
        ownershipEntities={entities.map((e) => ({
          id: e.id,
          name: e.name,
          entityType: e.entityType,
          ein: formatOwnershipEin(e.taxIdEnc),
        }))}
      />
    </div>
  );
}
