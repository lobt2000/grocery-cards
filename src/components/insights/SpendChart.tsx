import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { ti } from '../../i18n/insights';
import { t } from '../../i18n/uk';
import { colors } from '../../theme';
import { formatMoneyUah } from '../../util/units';
import { barHeight, type MonthBar } from './math';

const HEIGHT = 120;
const GAP = 2;

/** Silpo and ATB bars side by side for each month, with per-month and per-store totals. */
export function SpendChart({ bars }: { bars: MonthBar[] }) {
  const [width, setWidth] = useState(0);
  const max = Math.max(...bars.map((b) => Math.max(b.silpoCents, b.atbCents)));
  const slot = width / bars.length;
  const barWidth = Math.max(0, slot * 0.35);
  const total = (key: 'silpoCents' | 'atbCents') => bars.reduce((sum, b) => sum + b[key], 0);

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Svg width={width} height={HEIGHT}>
        {bars.flatMap((bar, i) =>
          (['silpo', 'atb'] as const).map((store, j) => {
            const h = barHeight(bar[`${store}Cents`], max, HEIGHT);
            return (
              <Rect
                key={`${bar.month}-${store}`}
                x={i * slot + slot / 2 - barWidth - GAP / 2 + j * (barWidth + GAP)}
                y={HEIGHT - h}
                width={barWidth}
                height={h}
                rx={2}
                fill={colors[store]}
              />
            );
          }),
        )}
      </Svg>
      <View style={styles.axis}>
        {bars.map((bar) => (
          <View key={bar.month} style={styles.tick}>
            <Text style={styles.month}>{ti.month(bar.month)}</Text>
            <Text style={styles.amount} numberOfLines={1} adjustsFontSizeToFit>
              {Math.round(bar.totalCents / 100)} ₴
            </Text>
          </View>
        ))}
      </View>
      <View style={styles.legend}>
        <Text style={[styles.legendText, { color: colors.silpo }]}>
          ■ {t.stores.silpo}: {formatMoneyUah(total('silpoCents'))}
        </Text>
        <Text style={[styles.legendText, { color: colors.atb }]}>
          ■ {t.stores.atb}: {formatMoneyUah(total('atbCents'))}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  axis: { flexDirection: 'row', marginTop: 6 },
  tick: { flex: 1, alignItems: 'center' },
  month: { color: colors.muted, fontSize: 12 },
  amount: { color: colors.text, fontSize: 11, fontWeight: '600' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 10, gap: 8 },
  legendText: { fontSize: 12, fontWeight: '700' },
});
