import type { LedgerCategoryKind } from "@prisma/client";
import { dollarsToCents, type Cents } from "@/lib/accounting/money";

/** Marks worksheet cells driven by property profile fields (not manual edits). */
export const PROFILE_NOTE_PREFIX = "property_profile:";
export const MANUAL_NOTE = "manual";

export type ProfileMoney = string | number | { toString(): string } | null | undefined;

export type ProfileLedgerLine = {
  /** Ledger category display name (matched case-insensitively). */
  categoryName: string;
  kind: LedgerCategoryKind;
  /** Stable key stored in MonthlyWorksheetAdjustment.notes */
  profileKey: string;
  /** Positive magnitude in cents before sign is applied by kind. */
  amountCents: Cents;
  /** monthly = same each month; annual = spread across 12 months. */
  cadence: "monthly" | "annual";
};

export function profileNote(profileKey: string): string {
  return `${PROFILE_NOTE_PREFIX}${profileKey}`;
}

export function isProfileNote(notes: string | null | undefined): boolean {
  return Boolean(notes?.startsWith(PROFILE_NOTE_PREFIX));
}

export function isManualNote(notes: string | null | undefined): boolean {
  return notes === MANUAL_NOTE;
}

function toPositiveCents(value: ProfileMoney): Cents | null {
  const cents = dollarsToCents(value == null ? null : value.toString());
  if (cents === null || cents === BigInt(0)) return null;
  return cents < BigInt(0) ? -cents : cents;
}

function signedForKind(kind: LedgerCategoryKind, positiveCents: Cents): Cents {
  return kind === "INCOME" ? positiveCents : -positiveCents;
}

/** Spread an annual amount across 12 months (remainder lands in December). */
export function annualCentsToMonthly(annualCents: Cents): Cents[] {
  const abs = annualCents < BigInt(0) ? -annualCents : annualCents;
  const base = abs / BigInt(12);
  const months = Array.from({ length: 12 }, () => base);
  months[11] = abs - base * BigInt(11);
  return months;
}

/**
 * Map property profile financial fields to ledger lines.
 * Annual amounts are converted to monthly planning figures when applied.
 */
export function buildProfileLedgerLines(input: {
  monthlyRent?: ProfileMoney;
  monthlyManagementFee?: ProfileMoney;
  otherMonthlyExpenses?: ProfileMoney;
  annualTax?: ProfileMoney;
  /** Combined annual insurance premiums. */
  annualInsurancePremium?: ProfileMoney;
  mortgageMonthlyPayment?: ProfileMoney;
  additionalIncome?: Array<{ name: string; monthlyAmount: ProfileMoney }>;
}): ProfileLedgerLine[] {
  const lines: ProfileLedgerLine[] = [];

  const rent = toPositiveCents(input.monthlyRent);
  if (rent) {
    lines.push({
      categoryName: "Rental income",
      kind: "INCOME",
      profileKey: "monthlyRent",
      amountCents: rent,
      cadence: "monthly",
    });
  }

  for (const row of input.additionalIncome ?? []) {
    const name = row.name?.toString().trim();
    const amount = toPositiveCents(row.monthlyAmount);
    if (!name || !amount) continue;
    lines.push({
      categoryName: name,
      kind: "INCOME",
      profileKey: `additionalIncome:${name.toLowerCase()}`,
      amountCents: amount,
      cadence: "monthly",
    });
  }

  const mgmt = toPositiveCents(input.monthlyManagementFee);
  if (mgmt) {
    lines.push({
      categoryName: "Property management fees",
      kind: "OPERATING_EXPENSE",
      profileKey: "monthlyManagementFee",
      amountCents: mgmt,
      cadence: "monthly",
    });
  }

  const other = toPositiveCents(input.otherMonthlyExpenses);
  if (other) {
    lines.push({
      categoryName: "Other operating expenses",
      kind: "OPERATING_EXPENSE",
      profileKey: "otherMonthlyExpenses",
      amountCents: other,
      cadence: "monthly",
    });
  }

  const tax = toPositiveCents(input.annualTax);
  if (tax) {
    lines.push({
      categoryName: "Property taxes",
      kind: "OPERATING_EXPENSE",
      profileKey: "annualTax",
      amountCents: tax,
      cadence: "annual",
    });
  }

  const insurance = toPositiveCents(input.annualInsurancePremium);
  if (insurance) {
    lines.push({
      categoryName: "Property insurance",
      kind: "OPERATING_EXPENSE",
      profileKey: "insurancePremium",
      amountCents: insurance,
      cadence: "annual",
    });
  }

  const mortgage = toPositiveCents(input.mortgageMonthlyPayment);
  if (mortgage) {
    // Without principal balance we post the full payment as mortgage interest planning.
    lines.push({
      categoryName: "Mortgage interest",
      kind: "OTHER_PNL_EXPENSE",
      profileKey: "mortgageMonthlyPayment",
      amountCents: mortgage,
      cadence: "monthly",
    });
  }

  return lines;
}

/** Signed cents for each month (Jan=0 … Dec=11). */
export function signedMonthlyCentsForLine(line: ProfileLedgerLine): Cents[] {
  if (line.cadence === "annual") {
    return annualCentsToMonthly(line.amountCents).map((c) => signedForKind(line.kind, c));
  }
  const signed = signedForKind(line.kind, line.amountCents);
  return Array.from({ length: 12 }, () => signed);
}
