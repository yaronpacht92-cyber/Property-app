/** Employer Identification Number helpers (US EIN / tax ID). */

/** Digits only (up to 9). */
export function normalizeEin(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.replace(/\D/g, "").slice(0, 9);
}

/** Format as XX-XXXXXXX when we have 9 digits; otherwise return digits as typed. */
export function formatEin(raw: string | null | undefined): string {
  const digits = normalizeEin(raw);
  if (!digits) return "";
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}-${digits.slice(2)}`;
}

/** Mask for display: XX-XXX1234 (last 4 visible when complete). */
export function maskEin(raw: string | null | undefined): string {
  const digits = normalizeEin(raw);
  if (!digits) return "";
  if (digits.length < 9) return formatEin(digits);
  return `XX-XXX${digits.slice(5)}`;
}

export function isValidEin(raw: string | null | undefined): boolean {
  const digits = normalizeEin(raw);
  return digits.length === 0 || digits.length === 9;
}
