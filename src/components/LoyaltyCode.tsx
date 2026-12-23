import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from '../i18n/uk';
import { colors, radius, spacing } from '../theme';
import type { TillStore } from '../util/tillSymbol';
import { TillCode } from './TillCode';

type Props = {
  store: TillStore;
  storeLabel: string;
  accent: string;
  payload: string | null;
  emptyHint: string;
  statusLine?: string | null;
  refreshing?: boolean;
  canRefresh?: boolean;
  onRefresh?: () => void;
  onPress?: () => void;
  onLongPress?: () => void;
  onSetupPress?: () => void;
};

export function LoyaltyCode({
  store,
  storeLabel,
  accent,
  payload,
  emptyHint,
  statusLine,
  refreshing,
  canRefresh,
  onRefresh,
  onPress,
  onLongPress,
  onSetupPress,
}: Props) {
  return (
    <Pressable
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
                onRefresh();
              }}
              hitSlop={10}
              style={[styles.refreshBtn, { borderColor: accent }]}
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
            {payload ? t.loyalty.qrReady : t.loyalty.setup}
          </Text>
        </View>
      </View>

      {payload ? (
        <View style={styles.codeWrap}>
          <View style={styles.qrPad}>
            <TillCode store={store} value={payload} size={180} />
          </View>
          <Text style={styles.payload} numberOfLines={2}>
            {payload.length > 28 ? `${payload.slice(0, 14)}…${payload.slice(-10)}` : payload}
          </Text>
          <Text style={styles.hint}>{t.loyalty.hint}</Text>
        </View>
      ) : (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{emptyHint}</Text>
          {onSetupPress ? (
            <Text style={[styles.setupLink, { color: accent }]}>{t.loyalty.openSetup}</Text>
          ) : null}
        </View>
      )}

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
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontSize: 18, fontWeight: '700' },
  refreshBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshText: { fontSize: 16, fontWeight: '700', lineHeight: 18 },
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
  status: { color: colors.muted, fontSize: 12, marginTop: 10, lineHeight: 16 },
});
