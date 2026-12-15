/**
 * Convert Silpo/ATB money fields to integer kopiyky (cents).
 *
 * Silpo MCP offline/online amounts (`sumReg`, `amount`, line `price`) are in UAH
 * (e.g. 888.12). Treating them as kopiyky made 888.12 show as 8.88.
 * Large whole integers (≥ 10000) are treated as already-kopiyky (loyalty API style).
 */
export function toCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (Number.isInteger(value) && Math.abs(value) >= 10000) {
    return Math.round(value);
  }
  return Math.round(value * 100);
}
