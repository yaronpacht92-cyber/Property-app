import type { Prisma } from "@prisma/client";

/** Portfolio P&L filter: cash/personal vs IRA-held properties. */
export type OwnershipKindFilter = "all" | "cash" | "ira";

export const ENTITY_TYPES = [
  "IRA",
  "Individual",
  "Trust",
  "LLC",
  "Corporation",
  "Partnership",
  "Other",
] as const;

export function parseOwnershipKind(value: string | null | undefined): OwnershipKindFilter {
  if (value === "cash" || value === "ira") return value;
  return "all";
}

export function isIraEntityType(entityType: string | null | undefined) {
  return (entityType ?? "").trim().toUpperCase() === "IRA";
}

/** Prisma where-clause for Property queries by cash vs IRA ownership. */
export function ownershipKindWhere(kind: OwnershipKindFilter): Prisma.PropertyWhereInput {
  if (kind === "ira") {
    return {
      ownershipEntity: {
        is: {
          deletedAt: null,
          entityType: { equals: "IRA", mode: "insensitive" },
        },
      },
    };
  }

  if (kind === "cash") {
    return {
      OR: [
        { ownershipEntityId: null },
        {
          ownershipEntity: {
            is: {
              deletedAt: null,
              OR: [
                { entityType: null },
                { NOT: { entityType: { equals: "IRA", mode: "insensitive" } } },
              ],
            },
          },
        },
      ],
    };
  }

  return {};
}

export function ownershipKindLabel(kind: OwnershipKindFilter) {
  if (kind === "cash") return "Cash / personal only";
  if (kind === "ira") return "IRA only";
  return "Cash and IRA";
}
