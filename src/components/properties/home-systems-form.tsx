"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { HelpTip } from "@/components/ui/help-tip";
import { saveHomeSystemsAction } from "@/server/actions/properties";
import {
  ROOF_AGE_BANDS,
  currentEstimatedRoofAge,
  customHomeSystemKey,
  installAgeYears,
  isRoofSystemKey,
  roofAgeBandLabel,
  type HomeSystemDraft,
  type RoofAgeSource,
} from "@/lib/home-systems";

const selectClassName =
  "min-h-14 w-full rounded-xl border-2 border-[var(--border-strong)] bg-white px-4 text-lg";

function systemsSignature(rows: HomeSystemDraft[]) {
  return JSON.stringify(
    rows.map((row) => ({
      systemKey: row.systemKey,
      name: row.name,
      installYear: row.installYear,
      ageSource: row.ageSource,
      inspectionYear: row.inspectionYear,
      estimatedAgeBand: row.estimatedAgeBand,
      sortOrder: row.sortOrder,
    })),
  );
}

export function HomeSystemsForm({
  propertyId,
  initialSystems,
  readOnly = false,
}: {
  propertyId: string;
  initialSystems: HomeSystemDraft[];
  readOnly?: boolean;
}) {
  const [systems, setSystems] = useState<HomeSystemDraft[]>(initialSystems);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const currentYear = useMemo(() => new Date().getFullYear(), []);
  const initialSignature = useMemo(() => systemsSignature(initialSystems), [initialSystems]);
  const skipNextServerSync = useRef(false);

  // Keep local draft aligned when the server refreshes after navigation.
  // Skip the immediate post-save refresh so the form does not flash empty/exact.
  useEffect(() => {
    if (skipNextServerSync.current) {
      skipNextServerSync.current = false;
      return;
    }
    setSystems(initialSystems);
  }, [initialSignature, initialSystems]);

  function updateRow(index: number, patch: Partial<HomeSystemDraft>) {
    setSystems((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function addCustomSystem() {
    setSystems((prev) => {
      const nextIndex = prev.filter((row) => !row.isStandard).length + 1;
      return [
        ...prev,
        {
          systemKey: customHomeSystemKey("Custom system", nextIndex),
          name: "",
          installYear: "",
          sortOrder: 100 + nextIndex * 10,
          isStandard: false,
          ageSource: "exact",
          inspectionYear: "",
          estimatedAgeBand: "",
        },
      ];
    });
  }

  function removeCustomSystem(index: number) {
    setSystems((prev) => prev.filter((row, i) => i !== index || row.isStandard));
  }

  function roofSummary(row: HomeSystemDraft) {
    if (row.ageSource === "estimated") {
      const inspectionYear = Number(row.inspectionYear);
      const current =
        row.inspectionYear && Number.isFinite(inspectionYear)
          ? currentEstimatedRoofAge(inspectionYear, row.estimatedAgeBand, currentYear)
          : null;
      const bandLabel = roofAgeBandLabel(row.estimatedAgeBand);
      if (!row.inspectionYear && !bandLabel) {
        return "Estimated age not set";
      }
      const parts = [
        row.inspectionYear ? `Inspected ${row.inspectionYear}` : null,
        bandLabel ? `then ${bandLabel}` : null,
        current ? `now about ${current}` : null,
      ].filter(Boolean);
      return parts.join(" · ");
    }

    const year = Number(row.installYear);
    const age = Number.isFinite(year) ? installAgeYears(year, currentYear) : null;
    if (!row.installYear) return "Install year not set";
    return `Installed ${row.installYear}${age != null ? ` · ${age} year${age === 1 ? "" : "s"} old` : ""}`;
  }

  if (readOnly) {
    return (
      <div className="space-y-3">
        {systems.map((row) => {
          const year = Number(row.installYear);
          const age = Number.isFinite(year) ? installAgeYears(year, currentYear) : null;
          const summary = isRoofSystemKey(row.systemKey)
            ? roofSummary(row)
            : row.installYear
              ? `Installed ${row.installYear}${age != null ? ` · ${age} year${age === 1 ? "" : "s"} old` : ""}`
              : "Install year not set";
          return (
            <div
              key={row.systemKey}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-white p-4"
            >
              <div>
                <p className="text-xl font-semibold">{row.name}</p>
                <p className="text-lg text-[var(--muted-foreground)]">{summary}</p>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <form
      className="space-y-5 rounded-2xl border border-[var(--border)] bg-white p-5"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const data = new FormData();
          data.set("systemsJson", JSON.stringify(systems));
          const result = await saveHomeSystemsAction(propertyId, data);
          if (result?.error) {
            setError(result.error);
            setMessage(null);
          } else {
            skipNextServerSync.current = true;
            setMessage(result?.success || "Home systems saved.");
            setError(null);
          }
        });
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">Home systems</h2>
          <p className="mt-1 text-lg text-[var(--muted-foreground)]">
            Track install years for the roof, AC, furnace, water heater, and any other systems you
            want to remember. For the roof, you can also record an estimated age from an inspection.
          </p>
        </div>
        <Button type="button" variant="secondary" size="small" onClick={addCustomSystem}>
          Add other system
        </Button>
      </div>

      <div className="space-y-3">
        {systems.map((row, index) => {
          const isRoof = isRoofSystemKey(row.systemKey);
          const yearNum = Number(row.installYear);
          const exactAge =
            row.installYear && Number.isFinite(yearNum)
              ? installAgeYears(yearNum, currentYear)
              : null;
          const inspectionYearNum = Number(row.inspectionYear);
          const estimatedCurrent =
            isRoof &&
            row.ageSource === "estimated" &&
            row.inspectionYear &&
            Number.isFinite(inspectionYearNum)
              ? currentEstimatedRoofAge(inspectionYearNum, row.estimatedAgeBand, currentYear)
              : null;

          return (
            <div
              key={row.systemKey}
              className={`grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--muted)] p-4 ${
                isRoof
                  ? "md:grid-cols-[1.2fr_1.6fr_auto]"
                  : "md:grid-cols-[1.4fr_1fr_auto]"
              }`}
            >
              <div className="space-y-2">
                <Label htmlFor={`system-name-${row.systemKey}`}>
                  {row.isStandard ? row.name : "System name"}
                </Label>
                {row.isStandard ? (
                  <p className="text-lg font-medium">{row.name}</p>
                ) : (
                  <Input
                    id={`system-name-${row.systemKey}`}
                    value={row.name}
                    onChange={(e) => updateRow(index, { name: e.target.value })}
                    placeholder="Example: Water softener"
                  />
                )}
                {isRoof ? (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center">
                      <Label htmlFor={`roof-age-source-${row.systemKey}`}>Age source</Label>
                      <HelpTip text="Use an exact install year when you know it. Otherwise record the inspection year and estimated age range from that visit." />
                    </div>
                    <select
                      id={`roof-age-source-${row.systemKey}`}
                      value={row.ageSource}
                      onChange={(e) =>
                        updateRow(index, { ageSource: e.target.value as RoofAgeSource })
                      }
                      className={selectClassName}
                    >
                      <option value="exact">Exact install year</option>
                      <option value="estimated">Estimated from inspection</option>
                    </select>
                  </div>
                ) : null}
              </div>

              {isRoof && row.ageSource === "estimated" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <div className="flex items-center">
                      <Label htmlFor={`roof-inspection-year-${row.systemKey}`}>
                        Inspection year
                      </Label>
                      <HelpTip text="Year the roof condition and estimated age were assessed." />
                    </div>
                    <Input
                      id={`roof-inspection-year-${row.systemKey}`}
                      value={row.inspectionYear}
                      onChange={(e) => updateRow(index, { inspectionYear: e.target.value })}
                      inputMode="numeric"
                      placeholder={`Example: ${currentYear - 5}`}
                    />
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center">
                      <Label htmlFor={`roof-age-band-${row.systemKey}`}>
                        Estimated age at inspection
                      </Label>
                    </div>
                    <select
                      id={`roof-age-band-${row.systemKey}`}
                      value={row.estimatedAgeBand}
                      onChange={(e) => updateRow(index, { estimatedAgeBand: e.target.value })}
                      className={selectClassName}
                    >
                      <option value="">Select a range</option>
                      {ROOF_AGE_BANDS.map((band) => (
                        <option key={band.value} value={band.value}>
                          {band.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {estimatedCurrent ? (
                    <p className="text-base text-[var(--muted-foreground)] sm:col-span-2">
                      Current estimated age: {estimatedCurrent}
                    </p>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center">
                    <Label htmlFor={`system-year-${row.systemKey}`}>Year installed</Label>
                    <HelpTip text="Leave blank if you do not know the install year yet." />
                  </div>
                  <Input
                    id={`system-year-${row.systemKey}`}
                    value={row.installYear}
                    onChange={(e) => updateRow(index, { installYear: e.target.value })}
                    inputMode="numeric"
                    placeholder={`Example: ${currentYear - 10}`}
                  />
                  {exactAge != null ? (
                    <p className="text-base text-[var(--muted-foreground)]">
                      About {exactAge} year{exactAge === 1 ? "" : "s"} old
                    </p>
                  ) : null}
                </div>
              )}

              <div className="flex items-end">
                {row.isStandard ? (
                  <span className="min-h-11 text-base text-[var(--muted-foreground)]">Standard</span>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="small"
                    onClick={() => removeCustomSystem(index)}
                  >
                    Remove
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {error ? <p className="text-[var(--danger)]">{error}</p> : null}
      {message ? <p className="text-[var(--success)]">{message}</p> : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving..." : "Save home systems"}
      </Button>
    </form>
  );
}
