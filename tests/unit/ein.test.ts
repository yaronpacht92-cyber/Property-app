import { describe, expect, it } from "vitest";
import { formatEin, isValidEin, maskEin, normalizeEin } from "@/lib/ein";

describe("EIN helpers", () => {
  it("normalizes to digits only", () => {
    expect(normalizeEin("12-3456789")).toBe("123456789");
    expect(normalizeEin("12 345 6789")).toBe("123456789");
    expect(normalizeEin("abc")).toBe("");
  });

  it("formats as XX-XXXXXXX", () => {
    expect(formatEin("123456789")).toBe("12-3456789");
    expect(formatEin("12")).toBe("12");
    expect(formatEin("123")).toBe("12-3");
    expect(formatEin("")).toBe("");
  });

  it("masks complete EINs for display", () => {
    expect(maskEin("12-3456789")).toBe("XX-XXX6789");
    expect(maskEin("12345")).toBe("12-345");
  });

  it("accepts empty or exactly 9 digits", () => {
    expect(isValidEin("")).toBe(true);
    expect(isValidEin("12-3456789")).toBe(true);
    expect(isValidEin("12345678")).toBe(false);
    expect(isValidEin("1234567890")).toBe(true); // truncated to 9
  });
});
