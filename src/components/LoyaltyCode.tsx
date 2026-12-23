import { Pressable, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { Barcode } from './Barcode';
import { t } from '../i18n/uk';
import { colors, radius, spacing } from '../theme';

type Props = {
  storeLabel: string;
  accent: string;
  payload: string | null;
  /** Silpo tills read the card number as a 1D barcode (like the plastic card). */
  codeKind?: 'qr' | 'barcode';
  emptyHint: string;
  statusLine?: string | null;
  onPress?: () => void;
  onLongPress?: () => void;
  onSetupPress?: () => void;
};

export function LoyaltyCode({
  storeLabel,
  accent,
  payload,
  codeKind = 'qr',
  emptyHint,
  statusLine,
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
        <Text style={[styles.badge, { backgroundColor: accent + '22', color: accent }]}>
          {payload ? (codeKind === 'barcode' ? t.loyalty.barcodeReady : t.loyalty.qrReady) : t.loyalty.setup}
        </Text>
      </View>

      {payload ? (
        <View style={styles.codeWrap}>
          <View style={styles.qrPad}>
            {codeKind === 'barcode' ? (
              <Barcode value={payload} width={260} height={90} />
            ) : (
              <QRCode value={payload} size={180} backgroundColor="#fff" color="#111" />
            )}
          </View>
          {codeKind === 'qr' ? (
            <Text style={styles.payload} numberOfLines={2}>
              {payload.length > 28 ? `${payload.slice(0, 14)}…${payload.slice(-10)}` : payload}
            </Text>
          ) : null}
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
  status: { color: colors.muted, fontSize: 12, marginTop: 10, lineHeight: 16 },
});
