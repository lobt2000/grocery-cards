import { useEffect } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import * as Brightness from 'expo-brightness';
import { TillCode } from '../components/TillCode';
import { useFullscreenCode } from '../hooks/useFullscreenCode';
import { isBarcodeFriendly } from '../util/barcode';
import { router, useLocalSearchParams } from 'expo-router';
import { t } from '../i18n/uk';
import { colors, spacing } from '../theme';

/** Opened from a widget/shortcut on a cold start there is nothing to go back to. */
function closeFullscreen() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export function FullscreenCodeScreen() {
  const params = useLocalSearchParams<{ store?: string; payload?: string }>();
  const store = params.store === 'atb' ? 'atb' : 'silpo';
  const { payload: code, refreshing, staleLine } = useFullscreenCode(store, params.payload);
  const payload = code ?? '';
  const accent = store === 'silpo' ? colors.silpo : colors.atb;
  const label = store === 'silpo' ? t.stores.silpo : t.stores.atb;
  const { width } = useWindowDimensions();
  // Silpo: barcode + small QR fallback; if the value can't be a barcode, TillCode shows one QR.
  const showBarcode = store === 'silpo' && isBarcodeFriendly(payload);

  useEffect(() => {
    // Window-level brightness: needs no permission (that's only for *system* brightness).
    let cancelled = false;
    let previous: number | null = null;
    (async () => {
      try {
        if (Platform.OS !== 'android') previous = await Brightness.getBrightnessAsync();
        if (!cancelled) await Brightness.setBrightnessAsync(1);
      } catch {
        // ignore — brightness is best-effort
      }
    })();
    return () => {
      cancelled = true;
      // Android: drop the per-activity override (safe even if set() lands after this).
      if (Platform.OS === 'android') void Brightness.restoreSystemBrightnessAsync().catch(() => {});
      else if (previous != null) void Brightness.setBrightnessAsync(previous).catch(() => {});
    };
  }, []);

  // Stale deep link / missing param — QR rendering throws on an empty value.
  if (!payload) {
    return (
      <Pressable style={styles.root} onPress={closeFullscreen}>
        {refreshing ? (
          <ActivityIndicator color={accent} size="large" />
        ) : (
          <Text style={styles.hint}>{t.fullscreen.empty}</Text>
        )}
      </Pressable>
    );
  }

  return (
    <Pressable style={styles.root} onPress={closeFullscreen}>
      <Text style={[styles.label, { color: accent }]}>{label}</Text>
      {staleLine ? <Text style={styles.stale}>{staleLine}</Text> : null}
      {showBarcode ? (
        <View style={styles.barcode}>
          <TillCode store={store} value={payload} size={Math.min(width - 32, 420)} />
        </View>
      ) : null}
      <View style={styles.qr}>
        {/* Silpo: small QR fallback under the barcode; ATB: its Data Matrix, large. */}
        <TillCode store={store} value={payload} size={showBarcode ? 180 : 280} format={showBarcode ? 'qr' : undefined} />
      </View>
      {showBarcode ? null : <Text style={styles.payload}>{payload}</Text>}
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
  barcode: { marginBottom: spacing.xl },
  qr: { padding: spacing.md, backgroundColor: '#fff' },
  payload: {
    marginTop: spacing.lg,
    color: '#222',
    fontSize: 13,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  hint: { marginTop: spacing.xl, color: '#666' },
  // Dark orange: readable on the white fullscreen background.
  stale: { color: '#C2410C', fontWeight: '700', marginTop: -spacing.md, marginBottom: spacing.lg },
});
