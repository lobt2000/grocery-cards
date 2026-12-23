import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import QRCode from 'react-native-qrcode-svg';
// Generic build: encoder + SVG only (the RN build pulls react-zlib-js for PNG output we don't use).
import { toSVG } from 'bwip-js/generic';
import { tillSymbolFormat, type TillStore, type TillSymbolFormat } from '../util/tillSymbol';
import { isBarcodeFriendly } from '../util/barcode';
import { Barcode } from './Barcode';

type Props = {
  store: TillStore;
  value: string;
  /** Square side for 2D codes; barcode width (height ≈ width / 2.8). */
  size: number;
  /** Override the store default (e.g. a QR fallback under the barcode). */
  format?: TillSymbolFormat;
};

/** Data Matrix as SVG: synchronous, crisp at any size, no PNG/zlib step, works on web. */
function DataMatrix({ value, size }: { value: string; size: number }) {
  const xml = useMemo(() => {
    try {
      return toSVG({ bcid: 'datamatrix', text: value, padding: 2, backgroundcolor: 'FFFFFF' });
    } catch {
      return null;
    }
  }, [value]);
  if (!xml) return <QRCode value={value} size={size} backgroundColor="#fff" color="#111" />;
  return (
    <View accessibilityLabel="Data Matrix" style={[styles.white, { width: size, height: size }]}>
      <SvgXml xml={xml} width={size} height={size} />
    </View>
  );
}

function TillCodeImpl({ store, value, size, format }: Props) {
  const wanted = format ?? tillSymbolFormat(store);
  const barcodeOk = useMemo(
    () => wanted !== 'barcode' || isBarcodeFriendly(value),
    [wanted, value],
  );
  switch (barcodeOk ? wanted : 'qr') {
    case 'datamatrix':
      return <DataMatrix value={value} size={size} />;
    case 'barcode':
      return <Barcode value={value} width={size} height={Math.round(size / 2.8)} />;
    default:
      return <QRCode value={value} size={size} backgroundColor="#fff" color="#111" />;
  }
}

export const TillCode = memo(TillCodeImpl);

const styles = StyleSheet.create({
  white: { backgroundColor: '#fff' },
});
