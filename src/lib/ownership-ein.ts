import { decryptSecret } from "@/lib/crypto";
import { formatEin, maskEin } from "@/lib/ein";

/** Decrypt OwnershipEntity.taxIdEnc to plain EIN digits (empty on missing/invalid). */
export function decryptOwnershipEin(taxIdEnc: string | null | undefined): string {
  if (!taxIdEnc) return "";
  try {
    return decryptSecret(taxIdEnc);
  } catch {
    return "";
  }
}

export function formatOwnershipEin(taxIdEnc: string | null | undefined): string {
  return formatEin(decryptOwnershipEin(taxIdEnc));
}

export function maskOwnershipEin(taxIdEnc: string | null | undefined): string {
  return maskEin(decryptOwnershipEin(taxIdEnc));
}
