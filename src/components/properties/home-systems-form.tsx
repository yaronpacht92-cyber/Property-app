"use client";

import { useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { HelpTip } from "@/components/ui/help-tip";
import { saveHomeSystemsAction } from "@/server/actions/properties";
import {
  customHomeSystemKey,
  installAgeYears,
  type HomeSystemDraft,
} from "@/lib/home-systems";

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
        },
      ];
    });
  }

  function removeCustomSystem(index: number) {
    setSystems((prev) => prev.filter((row, i) => i !== index || row.isStandard));
  }

  if (readOnly) {
    return (
      <div className="space-y-3">
        {systems.map((row) => {
          const year = Number(row.installYear);
          const age = Number.isFinite(year) ? installAgeYears(year, currentYear) : null;
          return (
            <div
              key={row.systemKey}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-white p-4"
            >
              <div>
                <p className="text-xl font-semibold">{row.name}</p>
                <p className="text-lg text-[var(--muted-foreground)]">
                  {row.installYear
                    ? `Installed ${row.installYear}${age != null ? ` · ${age} year${age === 1 ? "" : "s"} old` : ""}`
                    : "Install year not set"}
                </p>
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
      action={() => {
        startTransition(async () => {
          const data = new FormData();
          data.set("systemsJson", JSON.stringify(systems));
          const result = await saveHomeSystemsAction(propertyId, data);
          if (result?.error) {
            setError(result.error);
            setMessage(null);
          } else {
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
            want to remember.
          </p>
        </div>
        <Button type="button" variant="secondary" size="small" onClick={addCustomSystem}>
          Add other system
        </Button>
      </div>

      <div className="space-y-3">
        {systems.map((row, index) => {
          const yearNum = Number(row.installYear);
          const age =
            row.installYear && Number.isFinite(yearNum)
              ? installAgeYears(yearNum, currentYear)
              : null;
          return (
            <div
              key={row.systemKey}
              className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--muted)] p-4 md:grid-cols-[1.4fr_1fr_auto]"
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
              </div>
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
                {age != null ? (
                  <p className="text-base text-[var(--muted-foreground)]">
                    About {age} year{age === 1 ? "" : "s"} old
                  </p>
                ) : null}
              </div>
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
