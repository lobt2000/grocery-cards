export type TillStore = 'silpo' | 'atb';
export type TillSymbolFormat = 'qr' | 'datamatrix';

/** ATB till scanners expect Data Matrix (оферта); Silpo uses QR. */
export function tillSymbolFormat(store: TillStore): TillSymbolFormat {
  return store === 'atb' ? 'datamatrix' : 'qr';
}
