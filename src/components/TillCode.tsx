import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import * as bwipjs from '@bwip-js/react-native';
import QRCode from 'react-native-qrcode-svg';
import { tillSymbolFormat, type TillStore } from '../util/tillSymbol';

type Props = {
  store: TillStore;
  value: string;
  size: number;
};

type DataURL = bwipjs.DataURL;

export function TillCode({ store, value, size }: Props) {
  const format = tillSymbolFormat(store);

  if (format === 'qr') {
    return <QRCode value={value} size={size} backgroundColor="#fff" color="#111" />;
  }

  return <DataMatrixCode key={value} value={value} size={size} />;
}

function DataMatrixCode({ value, size }: { value: string; size: number }) {
  const [source, setSource] = useState<DataURL | null>(null);

  useEffect(() => {
    let cancelled = false;
    void bwipjs
      .toDataURL({
        bcid: 'datamatrix',
        text: value,
        scale: 6,
        padding: 2,
        backgroundcolor: 'FFFFFF',
        barcolor: '111111',
      })
      .then((img: DataURL) => {
        if (!cancelled) setSource(img);
      })
      .catch(() => {
        // leave placeholder if encode fails
      });
    return () => {
      cancelled = true;
    };
  }, [value]);

  if (!source) {
    return <View style={[styles.placeholder, { width: size, height: size }]} />;
  }

  return (
    <Image
      accessibilityLabel="Data Matrix"
      source={{ uri: source.uri }}
      style={{ width: size, height: size }}
      resizeMode="contain"
    />
  );
}

const styles = StyleSheet.create({
  placeholder: { backgroundColor: '#fff' },
});
