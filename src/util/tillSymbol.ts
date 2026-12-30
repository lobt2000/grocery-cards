export type TillStore = 'silpo' | 'atb';
export type TillSymbolFormat = 'barcode' | 'datamatrix' | 'qr';

/**
 * What each chain's till scanner expects:
 * - Silpo: the card number as a 1D barcode, like the plastic card. Tills were seen to reject it; the
 *   accepted QR is dynamic and is opened in the official app (see till/officialApps.ts).
 * - ATB: Data Matrix with the official app's code (see atb/tillCode.ts).
 */
export function tillSymbolFormat(store: TillStore): TillSymbolFormat {
  return store === 'atb' ? 'datamatrix' : 'barcode';
}
