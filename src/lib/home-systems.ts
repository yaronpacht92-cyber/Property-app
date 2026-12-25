/** Built-in home systems shown on every property. */
export const DEFAULT_HOME_SYSTEMS = [
  { systemKey: "ROOF", name: "Roof", sortOrder: 10 },
  { systemKey: "AC", name: "AC", sortOrder: 20 },
  { systemKey: "FURNACE", name: "Furnace", sortOrder: 30 },
  { systemKey: "WATER_HEATER", name: "Water heater", sortOrder: 40 },
] as const;

export type HomeSystemDraft = {
  systemKey: string;
  name: string;
  installYear: string;
  sortOrder: number;
  isStandard: boolean;
};

export function isStandardHomeSystemKey(systemKey: string) {
  return DEFAULT_HOME_SYSTEMS.some((item) => item.systemKey === systemKey);
}

export function customHomeSystemKey(name: string, index: number) {
  const slug = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 40);
  return `CUSTOM:${slug || "SYSTEM"}_${index}`;
}

export function mergeHomeSystems(
  saved: Array<{ systemKey: string; name: string; installYear: number | null; sortOrder: number }>,
): HomeSystemDraft[] {
  const byKey = new Map(saved.map((row) => [row.systemKey, row]));
  const standards: HomeSystemDraft[] = DEFAULT_HOME_SYSTEMS.map((preset) => {
    const existing = byKey.get(preset.systemKey);
    return {
      systemKey: preset.systemKey,
      name: preset.name,
      installYear: existing?.installYear != null ? String(existing.installYear) : "",
      sortOrder: preset.sortOrder,
      isStandard: true,
    };
  });

  const customs = saved
    .filter((row) => !isStandardHomeSystemKey(row.systemKey))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((row) => ({
      systemKey: row.systemKey,
      name: row.name,
      installYear: row.installYear != null ? String(row.installYear) : "",
      sortOrder: row.sortOrder,
      isStandard: false,
    }));

  return [...standards, ...customs];
}

export function installAgeYears(installYear: number, asOfYear = new Date().getFullYear()) {
  if (!Number.isFinite(installYear) || installYear < 1800 || installYear > asOfYear + 1) {
    return null;
  }
  return Math.max(0, asOfYear - installYear);
}

export function parseHomeSystemsJson(raw?: string | null): HomeSystemDraft[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item, index) => {
        if (!item || typeof item !== "object") return null;
        const row = item as Record<string, unknown>;
        const name = String(row.name ?? "").trim();
        const installYear = String(row.installYear ?? "").trim();
        let systemKey = String(row.systemKey ?? "").trim();
        const isStandard = isStandardHomeSystemKey(systemKey);
        if (!isStandard) {
          if (!name) return null;
          if (!systemKey.startsWith("CUSTOM:")) {
            systemKey = customHomeSystemKey(name, index);
          }
        } else if (!name) {
          return null;
        }
        const sortOrderRaw = Number(row.sortOrder);
        return {
          systemKey,
          name: isStandard
            ? DEFAULT_HOME_SYSTEMS.find((p) => p.systemKey === systemKey)!.name
            : name,
          installYear,
          sortOrder: Number.isFinite(sortOrderRaw)
            ? sortOrderRaw
            : isStandard
              ? DEFAULT_HOME_SYSTEMS.find((p) => p.systemKey === systemKey)!.sortOrder
              : 100 + index,
          isStandard,
        } satisfies HomeSystemDraft;
      })
      .filter((row): row is HomeSystemDraft => Boolean(row));
  } catch {
    return [];
  }
}
