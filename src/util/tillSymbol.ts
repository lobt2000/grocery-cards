export type TillStore = 'silpo' | 'atb';
export type TillSymbolFormat = 'barcode' | 'datamatrix' | 'qr';

/**
 * What each chain's till scanner expects:
 * - Silpo: the card number as a 1D barcode, like the plastic card (the official app's QR is
 *   dynamic and intentionally not reproduced — see docs/research/silpo-api.md).
 * - ATB: Data Matrix (per the ATB offer/wallet code).
 */
export function tillSymbolFormat(store: TillStore): TillSymbolFormat {
  return store === 'atb' ? 'datamatrix' : 'barcode';
}
