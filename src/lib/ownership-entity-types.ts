/** Legal entity types offered when creating or editing a property ownership entity. */
export const OWNERSHIP_ENTITY_TYPES = [
  "Trust",
  "LLC",
  "IRA",
  "Corporation",
  "Partnership",
  "Individual",
  "Other",
] as const;

export type OwnershipEntityType = (typeof OWNERSHIP_ENTITY_TYPES)[number];
