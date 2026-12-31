import { useEffect } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import * as Brightness from 'expo-brightness';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { TillCode } from '../components/TillCode';
import { Button } from '../components/ui/Button';
import { openSilpoQr } from '../till/officialApps';
import { useFullscreenCode } from '../hooks/useFullscreenCode';
import { isBarcodeFriendly } from '../util/barcode';
import { router, useLocalSearchParams } from 'expo-router';
import { t } from '../i18n/uk';
import { colors, onWhite, spacing } from '../theme';

/** Opened from a widget/shortcut on a cold start there is nothing to go back to. */
function closeFullscreen() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export function FullscreenCodeScreen() {
  // The code must not go dark while waiting for the scanner.
  useKeepAwake();
  const params = useLocalSearchParams<{ store?: string }>();
  const store = params.store === 'atb' ? 'atb' : 'silpo';
  const { payload: code, loading, warnLine } = useFullscreenCode(store);
  const payload = code ?? '';
  const accent = store === 'silpo' ? colors.silpo : colors.atb;
  const label = store === 'silpo' ? t.stores.silpo : t.stores.atb;
  const { width } = useWindowDimensions();
  // Silpo: the card number as a barcode; if the value can't be one, TillCode shows a QR.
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
        <StatusBar style="dark" />
        {loading ? (
          <ActivityIndicator color={accent} size="large" />
        ) : (
          <Text style={styles.hint}>{t.fullscreen.empty}</Text>
        )}
      </Pressable>
    );
  }

  return (
    <Pressable style={styles.root} onPress={closeFullscreen}>
      <StatusBar style="dark" />
      <Text style={[styles.label, { color: onWhite[store] }]}>{label}</Text>
      {warnLine ? <Text style={styles.stale}>{warnLine}</Text> : null}
      {showBarcode ? (
        <View style={styles.barcode}>
          <TillCode store={store} value={payload} size={Math.min(width - 32, 420)} />
        </View>
      ) : (
        <View style={styles.qr}>
          <TillCode store={store} value={payload} size={Math.min(width - 48, 320)} />
        </View>
      )}
      {store === 'silpo' ? (
        <Button
          label={t.loyalty.openSilpoQr}
          color={accent}
          onPress={() => void openSilpoQr()}
          style={styles.action}
        />
      ) : null}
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
  action: { alignSelf: 'stretch', marginTop: spacing.lg, marginBottom: 0 },
  hint: { marginTop: spacing.xl, color: '#666', textAlign: 'center' },
  // Dark orange: readable on the white fullscreen background.
  stale: { color: '#C2410C', fontWeight: '700', marginTop: -spacing.md, marginBottom: spacing.lg },
});
