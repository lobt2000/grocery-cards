import { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { t } from '../i18n/uk';
import { barRuns, encodeBarcode } from '../util/barcode';

type Props = {
  value: string;
  width: number;
  height: number;
  showText?: boolean;
};

/** Quiet zone each side, in modules (spec minimum is 10 for CODE128, 11 for EAN-13). */
const QUIET = 11;

function BarcodeImpl({ value, width, height, showText = true }: Props) {
  const encoded = useMemo(() => encodeBarcode(value), [value]);
  const runs = useMemo(() => (encoded ? barRuns(encoded.bits) : []), [encoded]);
  if (!encoded) return null;

  const modules = encoded.bits.length + QUIET * 2;
  return (
    <View style={styles.wrap}>
      <Svg
        width={width}
        height={height}
        viewBox={`0 0 ${modules} ${height}`}
        preserveAspectRatio="none"
        accessibilityLabel={t.loyalty.barcodeA11y(value)}
      >
        <Rect x={0} y={0} width={modules} height={height} fill="#fff" />
        {runs.map(([x, w]) => (
          <Rect key={x} x={x + QUIET} y={0} width={w} height={height} fill="#000" />
        ))}
      </Svg>
      {showText ? <Text style={styles.text}>{value}</Text> : null}
    </View>
  );
}

export const Barcode = memo(BarcodeImpl);

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', backgroundColor: '#fff' },
  text: {
    marginTop: 4,
    color: '#111',
    fontSize: 14,
    letterSpacing: 2,
    fontVariant: ['tabular-nums'],
  },
});
