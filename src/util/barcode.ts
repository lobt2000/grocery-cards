import barcodes from 'jsbarcode/bin/barcodes';

export type BarcodeFormat = 'EAN13' | 'CODE128';

export type EncodedBarcode = {
  format: BarcodeFormat;
  /** Module string: '1' = bar, '0' = space, one char per narrowest bar width. */
  bits: string;
};

export function isValidEan13(value: string): boolean {
  if (!/^\d{13}$/.test(value)) return false;
  const digits = value.split('').map(Number);
  const sum = digits
    .slice(0, 12)
    .reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === digits[12];
}

function flatten(encoded: { data: string } | { data: string }[]): string {
  return Array.isArray(encoded) ? encoded.map((e) => e.data).join('') : encoded.data;
}

/**
 * Loyalty card numbers: EAN-13 when the checksum is valid (what printed cards use),
 * otherwise CODE128 (handles any ASCII, auto-picks the denser C set for digits).
 */
export function encodeBarcode(value: string): EncodedBarcode | null {
  const v = value.trim();
  if (!v) return null;
  try {
    if (isValidEan13(v)) {
      const enc = new barcodes.EAN13(v, { flat: true });
      if (enc.valid()) return { format: 'EAN13', bits: flatten(enc.encode()) };
    }
    const enc = new barcodes.CODE128(v, {});
    if (!enc.valid()) return null;
    return { format: 'CODE128', bits: flatten(enc.encode()) };
  } catch {
    return null;
  }
}

/** Merge consecutive '1' modules into [start, width] runs — far fewer SVG nodes. */
export function barRuns(bits: string): [number, number][] {
  const runs: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= bits.length; i += 1) {
    const on = bits[i] === '1';
    if (on && start < 0) start = i;
    else if (!on && start >= 0) {
      runs.push([start, i - start]);
      start = -1;
    }
  }
  return runs;
}

/** Longer values give sub-pixel bars at card size — a QR scans better. */
export const MAX_BARCODE_CHARS = 20;

/** Whether `value` makes a scannable 1D barcode (else show a QR instead). */
export function isBarcodeFriendly(value: string): boolean {
  return value.trim().length <= MAX_BARCODE_CHARS && encodeBarcode(value) != null;
}
