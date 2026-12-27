import { HomeSystemsForm } from "@/components/properties/home-systems-form";
import { mergeHomeSystems } from "@/lib/home-systems";
import { prisma } from "@/lib/db";

/**
 * Loads home systems only when the Home Systems tab is open.
 * Never runs DDL here — create-if-missing stays on save — so a missing
 * table cannot take down Overview / other property tabs.
 */
export async function HomeSystemsPanel({
  propertyId,
  canEdit,
}: {
  propertyId: string;
  canEdit: boolean;
}) {
  let saved: Array<{
    systemKey: string;
    name: string;
    installYear: number | null;
    ageSource: string | null;
    inspectionYear: number | null;
    estimatedAgeBand: string | null;
    sortOrder: number;
  }> = [];

  try {
    saved = await prisma.propertyHomeSystem.findMany({
      where: { propertyId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        systemKey: true,
        name: true,
        installYear: true,
        ageSource: true,
        inspectionYear: true,
        estimatedAgeBand: true,
        sortOrder: true,
      },
    });
  } catch (error) {
    console.error("property_home_systems_tab_load_failed", error);
  }

  return (
    <HomeSystemsForm
      propertyId={propertyId}
      initialSystems={mergeHomeSystems(saved)}
      readOnly={!canEdit}
    />
  );
}
