import { describe, expect, it } from "vitest";
import {
  isIraEntityType,
  ownershipKindWhere,
  parseOwnershipKind,
} from "@/lib/ownership-kind";

describe("ownership kind helpers", () => {
  it("parses filter values", () => {
    expect(parseOwnershipKind("cash")).toBe("cash");
    expect(parseOwnershipKind("ira")).toBe("ira");
    expect(parseOwnershipKind("all")).toBe("all");
    expect(parseOwnershipKind(undefined)).toBe("all");
  });

  it("detects IRA entity types case-insensitively", () => {
    expect(isIraEntityType("IRA")).toBe(true);
    expect(isIraEntityType("ira")).toBe(true);
    expect(isIraEntityType(" LLC ")).toBe(false);
    expect(isIraEntityType(null)).toBe(false);
  });

  it("builds prisma filters for cash and IRA", () => {
    expect(ownershipKindWhere("all")).toEqual({});
    expect(ownershipKindWhere("ira")).toMatchObject({
      ownershipEntity: { is: { entityType: { equals: "IRA", mode: "insensitive" } } },
    });
    expect(ownershipKindWhere("cash")).toHaveProperty("OR");
  });
});
