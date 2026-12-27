import { describe, expect, it } from "vitest";
import {
  DEFAULT_HOME_SYSTEMS,
  currentEstimatedRoofAge,
  installAgeYears,
  mergeHomeSystems,
  parseHomeSystemsJson,
} from "@/lib/home-systems";

describe("home systems helpers", () => {
  it("exposes the standard systems", () => {
    expect(DEFAULT_HOME_SYSTEMS.map((item) => item.name)).toEqual([
      "Roof",
      "AC",
      "Furnace",
      "Water heater",
    ]);
  });

  it("merges saved years onto standard rows and keeps customs", () => {
    const merged = mergeHomeSystems([
      { systemKey: "ROOF", name: "Roof", installYear: 2015, sortOrder: 10 },
      {
        systemKey: "CUSTOM:SOFTENER_1",
        name: "Water softener",
        installYear: 2020,
        sortOrder: 110,
      },
    ]);
    expect(merged).toHaveLength(5);
    expect(merged[0]).toMatchObject({
      systemKey: "ROOF",
      installYear: "2015",
      isStandard: true,
      ageSource: "exact",
    });
    expect(merged[1]).toMatchObject({ systemKey: "AC", installYear: "", isStandard: true });
    expect(merged.at(-1)).toMatchObject({
      systemKey: "CUSTOM:SOFTENER_1",
      name: "Water softener",
      installYear: "2020",
      isStandard: false,
    });
  });

  it("merges roof estimated-age fields", () => {
    const merged = mergeHomeSystems([
      {
        systemKey: "ROOF",
        name: "Roof",
        installYear: null,
        sortOrder: 10,
        ageSource: "estimated",
        inspectionYear: 2017,
        estimatedAgeBand: "5-10",
      },
    ]);
    expect(merged[0]).toMatchObject({
      systemKey: "ROOF",
      ageSource: "estimated",
      inspectionYear: "2017",
      estimatedAgeBand: "5-10",
      installYear: "",
    });
  });

  it("parses systems JSON and drops blank custom rows", () => {
    expect(
      parseHomeSystemsJson(
        JSON.stringify([
          { systemKey: "AC", name: "AC", installYear: "2018", sortOrder: 20 },
          { systemKey: "CUSTOM:X", name: "  ", installYear: "2019", sortOrder: 100 },
          { name: "Generator", installYear: "2021", sortOrder: 120 },
        ]),
      ),
    ).toEqual([
      {
        systemKey: "AC",
        name: "AC",
        installYear: "2018",
        sortOrder: 20,
        isStandard: true,
        ageSource: "exact",
        inspectionYear: "",
        estimatedAgeBand: "",
      },
      {
        systemKey: "CUSTOM:GENERATOR_2",
        name: "Generator",
        installYear: "2021",
        sortOrder: 120,
        isStandard: false,
        ageSource: "exact",
        inspectionYear: "",
        estimatedAgeBand: "",
      },
    ]);
  });

  it("parses roof estimated age JSON", () => {
    expect(
      parseHomeSystemsJson(
        JSON.stringify([
          {
            systemKey: "ROOF",
            name: "Roof",
            installYear: "",
            sortOrder: 10,
            ageSource: "estimated",
            inspectionYear: "2017",
            estimatedAgeBand: "5-10",
          },
        ]),
      ),
    ).toEqual([
      {
        systemKey: "ROOF",
        name: "Roof",
        installYear: "",
        sortOrder: 10,
        isStandard: true,
        ageSource: "estimated",
        inspectionYear: "2017",
        estimatedAgeBand: "5-10",
      },
    ]);
  });

  it("computes install age", () => {
    expect(installAgeYears(2020, 2026)).toBe(6);
    expect(installAgeYears(1700, 2026)).toBeNull();
  });

  it("shifts roof estimated age ranges by years since inspection", () => {
    expect(currentEstimatedRoofAge(2017, "5-10", 2026)).toBe("14–19 years");
    expect(currentEstimatedRoofAge(2017, "0-5", 2026)).toBe("9–14 years");
    expect(currentEstimatedRoofAge(2017, "30+", 2026)).toBe("39+ years");
    expect(currentEstimatedRoofAge(2017, "unknown", 2026)).toBe("Unknown");
    expect(currentEstimatedRoofAge(1700, "5-10", 2026)).toBeNull();
  });
});
