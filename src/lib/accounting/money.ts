/** Integer-cent money helpers. Avoid floating point for ledger math. */

export type Cents = bigint;

export function dollarsToCents(value: string | number | null | undefined): Cents | null {
  if (value === null || value === undefined || value === "") return null;
  const raw = String(value).trim().replace(/[$,\s]/g, "");
  if (!raw || raw === "-" || raw === "." || raw === "-.") return null;
  const negative = raw.startsWith("-") || raw.startsWith("(");
  const cleaned = raw.replace(/^[-(]|[)]$/g, "");
  const match = cleaned.match(/^(\d+)(?:\.(\d{0,2}))?$/);
  if (!match) {
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return null;
    const cents = BigInt(Math.round(Math.abs(n) * 100));
    return negative ? -cents : cents;
  }
  const whole = BigInt(match[1]);
  const frac = (match[2] || "").padEnd(2, "0").slice(0, 2);
  const cents = whole * BigInt(100) + BigInt(frac || "0");
  return negative ? -cents : cents;
}

export function centsToNumber(cents: Cents): number {
  return Number(cents) / 100;
}

export function formatCents(cents: Cents | null | undefined, opts?: { empty?: string }): string {
  if (cents === null || cents === undefined) return opts?.empty ?? "";
  const n = centsToNumber(cents);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(n);
}

export function sumCents(values: Iterable<Cents>): Cents {
  let total = BigInt(0);
  for (const v of values) total += v;
  return total;
}

/** Display magnitude for expense entry UIs (always non-negative string dollars). */
export function centsToInputDollars(cents: Cents | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  const abs = cents < BigInt(0) ? -cents : cents;
  const whole = abs / BigInt(100);
  const frac = abs % BigInt(100);
  return `${whole}.${frac.toString().padStart(2, "0")}`;
}
