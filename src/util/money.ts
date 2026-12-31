/**
 * Receipt amounts (Silpo `sumReg` / `amount` / line `price`, ATB `total` / `price`) in UAH → integer
 * kopiyky. There is no «large whole numbers are already kopiyky» shortcut: it showed a 12 500 ₴
 * receipt as 125.00 ₴.
 */
export function toCents(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 100) : 0;
}
