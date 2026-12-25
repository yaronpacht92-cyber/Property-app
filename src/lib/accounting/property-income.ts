/** Starter additional income lines shown when adding a property (excludes rent). */
export const ADDITIONAL_INCOME_PRESETS = [
  { name: "Pet fees", placeholder: "Example: 50" },
  { name: "Late fees", placeholder: "Typical monthly total, if any" },
  { name: "Tenant reimbursements", placeholder: "Example: 75" },
] as const;

export type AdditionalIncomeDraft = {
  name: string;
  monthlyAmount: string;
};

export function parseAdditionalIncomeJson(raw?: string | null): AdditionalIncomeDraft[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        if (!item || typeof item !== "object") return null;
        const row = item as Record<string, unknown>;
        const name = String(row.name ?? "").trim();
        const monthlyAmount = String(row.monthlyAmount ?? "").trim();
        if (!name || !monthlyAmount) return null;
        return { name, monthlyAmount };
      })
      .filter((row): row is AdditionalIncomeDraft => Boolean(row));
  } catch {
    return [];
  }
}
