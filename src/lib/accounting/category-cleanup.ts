/** Categories that should not appear on property / portfolio worksheets. */
const HIDDEN_WORKSHEET_CATEGORY_NAMES = new Set(["imported (quicken)"]);

export function isHiddenWorksheetCategory(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  if (HIDDEN_WORKSHEET_CATEGORY_NAMES.has(normalized)) return true;
  // Legacy variants from Quicken migration / imports
  return normalized.includes("quicken") && normalized.includes("import");
}

export type CategoryDedupeFields = {
  id: string;
  name: string;
  kind: string;
  propertyId: string | null;
  isSystemDefault: boolean;
  createdAt: Date;
};

/** Prefer org-wide system defaults, then org-wide, then oldest property-scoped. */
export function pickCanonicalCategory<T extends CategoryDedupeFields>(group: T[]): T {
  if (group.length === 1) return group[0];
  return [...group].sort((a, b) => {
    if (a.isSystemDefault !== b.isSystemDefault) return a.isSystemDefault ? -1 : 1;
    const aOrg = a.propertyId == null ? 0 : 1;
    const bOrg = b.propertyId == null ? 0 : 1;
    if (aOrg !== bOrg) return aOrg - bOrg;
    return a.createdAt.getTime() - b.createdAt.getTime();
  })[0];
}

export function categoryDedupeKey(kind: string, name: string): string {
  return `${kind}::${name.trim().toLowerCase()}`;
}

/** Collapse categories that share kind + name (case-insensitive). */
export function dedupeCategoriesByNameKind<T extends CategoryDedupeFields>(
  categories: T[],
): { visible: T[]; duplicates: Array<{ canonical: T; extras: T[] }> } {
  const groups = new Map<string, T[]>();
  for (const category of categories) {
    if (isHiddenWorksheetCategory(category.name)) continue;
    const key = categoryDedupeKey(category.kind, category.name);
    const list = groups.get(key) ?? [];
    list.push(category);
    groups.set(key, list);
  }

  const visible: T[] = [];
  const duplicates: Array<{ canonical: T; extras: T[] }> = [];
  for (const group of groups.values()) {
    const canonical = pickCanonicalCategory(group);
    visible.push(canonical);
    const extras = group.filter((c) => c.id !== canonical.id);
    if (extras.length) duplicates.push({ canonical, extras });
  }

  visible.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind.localeCompare(b.kind);
    return a.name.localeCompare(b.name);
  });

  return { visible, duplicates };
}
