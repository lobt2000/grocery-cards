import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from '../i18n/uk';
import { colors, radius, spacing } from '../theme';
import { tillSymbolFormat, type TillStore } from '../util/tillSymbol';
import { Button } from './ui/Button';
import { TillCode } from './TillCode';

type Props = {
  /** Decides the till symbol (Silpo barcode, ATB Data Matrix). */
  store: TillStore;
  storeLabel: string;
  accent: string;
  payload: string | null;
  emptyHint: string;
  statusLine?: string | null;
  /** Warning under the code, e.g. refresh failed and the saved code is shown. */
  warnLine?: string | null;
  /** ↻ button: re-fetch the code from the store (shown when logged in). */
  canRefresh?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  onPress?: () => void;
  onLongPress?: () => void;
  onSetupPress?: () => void;
  /** Main button under the code (e.g. open the official app). */
  action?: { label: string; onPress: () => void };
};

export function LoyaltyCode({
  storeLabel,
  accent,
  store,
  payload,
  emptyHint,
  statusLine,
  warnLine,
  canRefresh,
  refreshing,
  onRefresh,
  onPress,
  onLongPress,
  onSetupPress,
  action,
}: Props) {
  const format = tillSymbolFormat(store);
  const ready =
    format === 'barcode'
      ? t.loyalty.barcodeReady
      : format === 'datamatrix'
        ? t.loyalty.dataMatrixReady
        : t.loyalty.qrReady;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={payload ? onPress : onSetupPress}
      onLongPress={onLongPress ?? onSetupPress}
      style={({ pressed }) => [styles.card, { borderColor: accent }, pressed && styles.pressed]}
    >
      <View style={styles.header}>
        <Text style={[styles.label, { color: accent }]}>{storeLabel}</Text>
        <View style={styles.headerRight}>
          {canRefresh && onRefresh ? (
            <Pressable
              onPress={(e) => {
                e.stopPropagation?.();
                // Not `disabled`: a disabled button lets the tap through to the card (opens fullscreen).
                if (!refreshing) onRefresh();
              }}
              accessibilityState={{ busy: refreshing, disabled: refreshing }}
              hitSlop={12}
              style={[styles.refreshBtn, { borderColor: accent }]}
              accessibilityRole="button"
              accessibilityLabel={t.loyalty.refresh}
            >
              {refreshing ? (
                <ActivityIndicator size="small" color={accent} />
              ) : (
                <Text style={[styles.refreshText, { color: accent }]}>↻</Text>
              )}
            </Pressable>
          ) : null}
          <Text style={[styles.badge, { backgroundColor: accent + '22', color: accent }]}>
            {payload ? ready : t.loyalty.setup}
          </Text>
        </View>
      </View>

      {payload ? (
        <View style={styles.codeWrap}>
          <View style={styles.qrPad}>
            <TillCode store={store} value={payload} size={format === 'barcode' ? 260 : 180} />
          </View>
          {format !== 'barcode' ? (
            <Text style={styles.payload} numberOfLines={2}>
              {payload.length > 28 ? `${payload.slice(0, 14)}…${payload.slice(-10)}` : payload}
            </Text>
          ) : null}
          <Text style={styles.hint}>{canRefresh ? t.loyalty.hint : t.loyalty.hintNoRefresh}</Text>
        </View>
      ) : (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{emptyHint}</Text>
          {onSetupPress ? (
            <Text style={[styles.setupLink, { color: accent }]}>{t.loyalty.openSetup}</Text>
          ) : null}
        </View>
      )}

      {action ? (
        <Button label={action.label} color={accent} onPress={action.onPress} style={styles.action} />
      ) : null}
      {warnLine ? <Text style={styles.warn}>{warnLine}</Text> : null}
      {statusLine ? <Text style={styles.status}>{statusLine}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 2,
    padding: spacing.lg,
    marginBottom: 14,
  },
  pressed: { opacity: 0.92 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  refreshBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshText: { fontSize: 16, fontWeight: '700', lineHeight: 18 },
  label: { fontSize: 18, fontWeight: '700' },
  badge: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  codeWrap: { alignItems: 'center', gap: 10 },
  qrPad: {
    backgroundColor: '#fff',
    padding: spacing.md,
    borderRadius: radius.md,
  },
  payload: { color: colors.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
  hint: { color: colors.muted, fontSize: 11, textAlign: 'center' },
  empty: {
    minHeight: 140,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    gap: 10,
  },
  emptyText: { color: colors.muted, textAlign: 'center', lineHeight: 20 },
  setupLink: { fontWeight: '700' },
  action: { marginTop: spacing.md, marginBottom: 0 },
  status: { color: colors.muted, fontSize: 12, marginTop: 10, lineHeight: 16 },
  warn: { color: colors.warn, fontSize: 13, fontWeight: '700', marginTop: 10 },
});
