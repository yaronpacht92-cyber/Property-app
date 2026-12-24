import type { LedgerCategoryKind } from "@prisma/client";

export type DefaultCategorySeed = {
  name: string;
  kind: LedgerCategoryKind;
  sortOrder: number;
};

/** Default income categories shown on property P&Ls (users can still add custom ones). */
export const DEFAULT_INCOME_CATEGORY_NAMES = [
  "Rental income",
  "Late fees",
  "Tenant reimbursements",
  "Pet fees",
] as const;

/** Starting portfolio-wide categories. Users can customize per property later. */
export const DEFAULT_LEDGER_CATEGORIES: DefaultCategorySeed[] = [
  { name: "Rental income", kind: "INCOME", sortOrder: 10 },
  { name: "Late fees", kind: "INCOME", sortOrder: 20 },
  { name: "Tenant reimbursements", kind: "INCOME", sortOrder: 30 },
  { name: "Pet fees", kind: "INCOME", sortOrder: 40 },

  { name: "Property taxes", kind: "OPERATING_EXPENSE", sortOrder: 110 },
  { name: "Property insurance", kind: "OPERATING_EXPENSE", sortOrder: 120 },
  { name: "HOA or association fees", kind: "OPERATING_EXPENSE", sortOrder: 130 },
  { name: "Property management fees", kind: "OPERATING_EXPENSE", sortOrder: 140 },
  { name: "Repairs and maintenance", kind: "OPERATING_EXPENSE", sortOrder: 150 },
  { name: "Landscaping", kind: "OPERATING_EXPENSE", sortOrder: 160 },
  { name: "Utilities", kind: "OPERATING_EXPENSE", sortOrder: 170 },
  { name: "Cleaning", kind: "OPERATING_EXPENSE", sortOrder: 180 },
  { name: "Pest control", kind: "OPERATING_EXPENSE", sortOrder: 190 },
  { name: "Advertising and leasing", kind: "OPERATING_EXPENSE", sortOrder: 200 },
  { name: "Legal and professional fees", kind: "OPERATING_EXPENSE", sortOrder: 210 },
  { name: "Licenses and permits", kind: "OPERATING_EXPENSE", sortOrder: 220 },
  { name: "Other operating expenses", kind: "OPERATING_EXPENSE", sortOrder: 230 },

  { name: "Mortgage interest", kind: "OTHER_PNL_EXPENSE", sortOrder: 310 },
  { name: "Other financing expenses", kind: "OTHER_PNL_EXPENSE", sortOrder: 320 },
  { name: "Depreciation", kind: "OTHER_PNL_EXPENSE", sortOrder: 330 },

  { name: "Mortgage principal", kind: "NON_PNL_CASH", sortOrder: 410 },
  { name: "Capital improvements", kind: "NON_PNL_CASH", sortOrder: 420 },
  { name: "Owner contributions", kind: "NON_PNL_CASH", sortOrder: 430 },
  { name: "Owner distributions", kind: "NON_PNL_CASH", sortOrder: 440 },
  { name: "Security deposits", kind: "NON_PNL_CASH", sortOrder: 450 },
  { name: "Loan proceeds", kind: "NON_PNL_CASH", sortOrder: 460 },
  { name: "Transfers", kind: "NON_PNL_CASH", sortOrder: 470 },
];

export function kindLabel(kind: LedgerCategoryKind): string {
  switch (kind) {
    case "INCOME":
      return "Income";
    case "OPERATING_EXPENSE":
      return "Operating expense";
    case "OTHER_PNL_EXPENSE":
      return "Other P&L expense";
    case "NON_PNL_CASH":
      return "Non-P&L cash movement";
  }
}
