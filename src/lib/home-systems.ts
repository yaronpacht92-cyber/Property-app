/** Built-in home systems shown on every property. */
export const DEFAULT_HOME_SYSTEMS = [
  { systemKey: "ROOF", name: "Roof", sortOrder: 10 },
  { systemKey: "AC", name: "AC", sortOrder: 20 },
  { systemKey: "FURNACE", name: "Furnace", sortOrder: 30 },
  { systemKey: "WATER_HEATER", name: "Water heater", sortOrder: 40 },
] as const;

/** Roof estimated-age bands from inspection (five-year increments). */
export const ROOF_AGE_BANDS = [
  { value: "0-5", label: "0–5 years", min: 0, max: 5 },
  { value: "5-10", label: "5–10 years", min: 5, max: 10 },
  { value: "10-15", label: "10–15 years", min: 10, max: 15 },
  { value: "15-20", label: "15–20 years", min: 15, max: 20 },
  { value: "20-25", label: "20–25 years", min: 20, max: 25 },
  { value: "25-30", label: "25–30 years", min: 25, max: 30 },
  { value: "30+", label: "30+ years", min: 30, max: null },
  { value: "unknown", label: "Unknown", min: null, max: null },
] as const;

export type RoofAgeBandValue = (typeof ROOF_AGE_BANDS)[number]["value"];
export type RoofAgeSource = "exact" | "estimated";

export type HomeSystemDraft = {
  systemKey: string;
  name: string;
  installYear: string;
  sortOrder: number;
  isStandard: boolean;
  /** Roof only: exact install year vs estimated from inspection. */
  ageSource: RoofAgeSource;
  /** Roof only: year the roof was inspected for estimated age. */
  inspectionYear: string;
  /** Roof only: estimated age band at inspection. */
  estimatedAgeBand: string;
};

export function isStandardHomeSystemKey(systemKey: string) {
  return DEFAULT_HOME_SYSTEMS.some((item) => item.systemKey === systemKey);
}

export function isRoofSystemKey(systemKey: string) {
  return systemKey === "ROOF";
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

export function roofAgeBandLabel(value: string) {
  return ROOF_AGE_BANDS.find((band) => band.value === value)?.label ?? null;
}

export function isRoofAgeBandValue(value: string): value is RoofAgeBandValue {
  return ROOF_AGE_BANDS.some((band) => band.value === value);
}

/**
 * Shift an inspection-time age band forward by the years since inspection.
 * Example: 2017 + 5–10 → in 2026 → 14–19 years.
 */
export function currentEstimatedRoofAge(
  inspectionYear: number,
  bandValue: string,
  asOfYear = new Date().getFullYear(),
): string | null {
  if (!Number.isFinite(inspectionYear) || inspectionYear < 1800 || inspectionYear > asOfYear + 1) {
    return null;
  }
  const band = ROOF_AGE_BANDS.find((item) => item.value === bandValue);
  if (!band) return null;
  if (band.value === "unknown" || band.min == null) return "Unknown";

  const elapsed = Math.max(0, asOfYear - inspectionYear);
  const currentMin = band.min + elapsed;
  if (band.max == null) {
    return `${currentMin}+ years`;
  }
  const currentMax = band.max + elapsed;
  return `${currentMin}–${currentMax} years`;
}

type SavedHomeSystem = {
  systemKey: string;
  name: string;
  installYear: number | null;
  sortOrder: number;
  ageSource?: string | null;
  inspectionYear?: number | null;
  estimatedAgeBand?: string | null;
};

function normalizeAgeSource(
  systemKey: string,
  ageSource: string | null | undefined,
  installYear: number | null | undefined,
  inspectionYear: number | null | undefined,
  estimatedAgeBand: string | null | undefined,
): RoofAgeSource {
  if (!isRoofSystemKey(systemKey)) return "exact";
  if (ageSource === "estimated" || ageSource === "exact") return ageSource;
  if (inspectionYear != null || (estimatedAgeBand && estimatedAgeBand !== "")) {
    return "estimated";
  }
  if (installYear != null) return "exact";
  return "exact";
}

function toDraft(row: SavedHomeSystem, fallbackName: string, isStandard: boolean): HomeSystemDraft {
  return {
    systemKey: row.systemKey,
    name: isStandard ? fallbackName : row.name,
    installYear: row.installYear != null ? String(row.installYear) : "",
    sortOrder: row.sortOrder,
    isStandard,
    ageSource: normalizeAgeSource(
      row.systemKey,
      row.ageSource,
      row.installYear,
      row.inspectionYear,
      row.estimatedAgeBand,
    ),
    inspectionYear: row.inspectionYear != null ? String(row.inspectionYear) : "",
    estimatedAgeBand: row.estimatedAgeBand && isRoofAgeBandValue(row.estimatedAgeBand)
      ? row.estimatedAgeBand
      : "",
  };
}

export function mergeHomeSystems(saved: SavedHomeSystem[]): HomeSystemDraft[] {
  const byKey = new Map(saved.map((row) => [row.systemKey, row]));
  const standards: HomeSystemDraft[] = DEFAULT_HOME_SYSTEMS.map((preset) => {
    const existing = byKey.get(preset.systemKey);
    if (!existing) {
      return {
        systemKey: preset.systemKey,
        name: preset.name,
        installYear: "",
        sortOrder: preset.sortOrder,
        isStandard: true,
        ageSource: "exact",
        inspectionYear: "",
        estimatedAgeBand: "",
      };
    }
    return toDraft({ ...existing, systemKey: preset.systemKey }, preset.name, true);
  });

  const customs = saved
    .filter((row) => !isStandardHomeSystemKey(row.systemKey))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((row) => toDraft(row, row.name, false));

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
        const ageSourceRaw = String(row.ageSource ?? "").trim();
        const inspectionYear = String(row.inspectionYear ?? "").trim();
        const estimatedAgeBand = String(row.estimatedAgeBand ?? "").trim();
        const ageSource = normalizeAgeSource(
          systemKey,
          ageSourceRaw === "estimated" || ageSourceRaw === "exact" ? ageSourceRaw : null,
          installYear ? Number(installYear) : null,
          inspectionYear ? Number(inspectionYear) : null,
          estimatedAgeBand || null,
        );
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
          ageSource: isRoofSystemKey(systemKey) ? ageSource : "exact",
          inspectionYear: isRoofSystemKey(systemKey) ? inspectionYear : "",
          estimatedAgeBand:
            isRoofSystemKey(systemKey) && isRoofAgeBandValue(estimatedAgeBand)
              ? estimatedAgeBand
              : "",
        } satisfies HomeSystemDraft;
      })
      .filter((row): row is HomeSystemDraft => Boolean(row));
  } catch {
    return [];
  }
}
