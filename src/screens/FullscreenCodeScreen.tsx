import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Brightness from 'expo-brightness';
import QRCode from 'react-native-qrcode-svg';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { t } from '../i18n/uk';
import type { RootStackParamList } from '../navigation';
import { colors, spacing } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Fullscreen'>;

export function FullscreenCodeScreen({ navigation, route }: Props) {
  const { store, payload } = route.params;
  const accent = store === 'silpo' ? colors.silpo : colors.atb;
  const label = store === 'silpo' ? t.stores.silpo : t.stores.atb;

  useEffect(() => {
    let previous: number | null = null;
    (async () => {
      try {
        previous = await Brightness.getBrightnessAsync();
        const { status } = await Brightness.requestPermissionsAsync();
        if (status === 'granted') await Brightness.setBrightnessAsync(1);
      } catch {
        // ignore — brightness is best-effort
      }
    })();
    return () => {
      if (previous != null) {
        void Brightness.setBrightnessAsync(previous);
      }
    };
  }, []);

  return (
    <Pressable style={styles.root} onPress={() => navigation.goBack()}>
      <Text style={[styles.label, { color: accent }]}>{label}</Text>
      <View style={styles.qr}>
        <QRCode value={payload} size={280} backgroundColor="#fff" color="#111" />
      </View>
      <Text style={styles.payload}>{payload}</Text>
      <Text style={styles.hint}>
        {store === 'atb' ? t.fullscreen.atbHint : t.fullscreen.silpoHint}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xxl,
  },
  label: { fontSize: 22, fontWeight: '800', marginBottom: spacing.xl },
  qr: { padding: spacing.md, backgroundColor: '#fff' },
  payload: {
    marginTop: spacing.lg,
    color: '#222',
    fontSize: 13,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  hint: { marginTop: spacing.xl, color: '#666' },
});
