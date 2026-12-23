import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Polyline } from 'react-native-svg';
import type { PricePoint } from '../../db/insights';
import { ti } from '../../i18n/insights';
import { t } from '../../i18n/uk';
import { colors, radius, spacing, textStyles } from '../../theme';
import { formatDateUk } from '../../util/formatDateUk';
import { formatMoneyUah } from '../../util/units';
import { Button } from '../ui/Button';
import { sparklinePoints } from './math';

const HEIGHT = 100;
const PAD = 8;

export type PriceHistoryState = {
  title: string;
  /** null while loading. */
  points: PricePoint[] | null;
  error?: string;
};

function Sparkline({ points }: { points: PricePoint[] }) {
  const [width, setWidth] = useState(0);
  const xy = sparklinePoints(
    points.map((p) => p.unitPriceCents),
    width,
    HEIGHT,
    PAD,
  );
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 ? (
        <Svg width={width} height={HEIGHT}>
          <Polyline
            points={xy.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke={colors.primary}
            strokeWidth={2}
          />
          {xy.map((p, i) => (
            <Circle key={i} cx={p.x} cy={p.y} r={4} fill={colors[points[i].store]} />
          ))}
        </Svg>
      ) : null}
    </View>
  );
}

/** Bottom sheet with a sparkline and the list of past prices. Hidden when `state` is null. */
export function PriceHistorySheet({
  state,
  onClose,
}: {
  state: PriceHistoryState | null;
  onClose: () => void;
}) {
  const { bottom } = useSafeAreaInsets();
  return (
    <Modal visible={state != null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={ti.close} />
      <View style={[styles.sheet, { paddingBottom: spacing.lg + bottom }]}>
        <Text style={styles.caption}>{ti.historyTitle}</Text>
        <Text style={styles.title} numberOfLines={2}>
          {state?.title}
        </Text>
        {state?.error ? (
          <Text style={styles.error}>{state.error}</Text>
        ) : !state?.points ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : state.points.length === 0 ? (
          <Text style={styles.caption}>{ti.historyEmpty}</Text>
        ) : (
          <>
            <Sparkline points={state.points} />
            <ScrollView style={styles.list}>
              {[...state.points].reverse().map((p, i) => (
                <View key={i} style={styles.row}>
                  <Text style={[styles.store, { color: colors[p.store] }]}>{t.stores[p.store]}</Text>
                  <Text style={styles.date}>{formatDateUk(p.boughtAt)}</Text>
                  <Text style={styles.price}>{formatMoneyUah(p.unitPriceCents)}</Text>
                </View>
              ))}
            </ScrollView>
          </>
        )}
        <Button variant="secondary" label={ti.close} onPress={onClose} style={styles.close} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderColor: colors.border,
    borderWidth: 1,
    padding: spacing.lg,
    maxHeight: '75%',
  },
  caption: textStyles.caption,
  title: { color: colors.text, fontSize: 18, fontWeight: '800', marginBottom: spacing.md },
  loading: { marginVertical: spacing.xl },
  error: { color: colors.danger },
  list: { flexGrow: 0, flexShrink: 1, marginTop: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, gap: spacing.sm },
  store: { width: 56, fontWeight: '800', fontSize: 12 },
  date: { flex: 1, color: colors.muted, fontSize: 12 },
  price: { color: colors.text, fontWeight: '700' },
  close: { marginTop: spacing.md, marginBottom: 0 },
});
