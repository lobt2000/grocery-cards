import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, SectionList, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { PriceHistorySheet, type PriceHistoryState } from '../components/insights/PriceHistorySheet';
import {
  buildMonthBars,
  compareBasket,
  daysBetween,
  formatPercent,
  lastMonths,
  topMovers,
  type BasketComparison,
  type MonthBar,
} from '../components/insights/math';
import { SpendChart } from '../components/insights/SpendChart';
import { Button } from '../components/ui/Button';
import { countReceipts } from '../db/database';
import {
  getMonthlySpend,
  getPersonalInflation,
  getPriceHistory,
  getPurchasePredictions,
  getUsualBasket,
  type InflationItem,
  type PersonalInflation,
  type PurchasePrediction,
} from '../db/insights';
import { dayKey } from '../db/insightsMath';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { ti } from '../i18n/insights';
import { t } from '../i18n/uk';
import { syncAllReceipts } from '../sync/receipts';
import { colors, radius, spacing, textStyles } from '../theme';
import { formatMoneyUah } from '../util/units';

const MONTHS = 6;

type Data = {
  receipts: number;
  today: string;
  due: PurchasePrediction[];
  bars: MonthBar[];
  inflation: PersonalInflation;
  basket: BasketComparison;
};

type Row =
  | { kind: 'due'; item: PurchasePrediction }
  | { kind: 'spend'; bars: MonthBar[] }
  | { kind: 'inflation'; inflation: PersonalInflation }
  | { kind: 'mover'; item: InflationItem }
  | { kind: 'basket'; basket: BasketComparison }
  | { kind: 'empty'; text: string };

async function loadInsights(): Promise<Data> {
  const now = new Date();
  const [silpo, atb, predictions, spend, inflation, basket] = await Promise.all([
    countReceipts('silpo'),
    countReceipts('atb'),
    getPurchasePredictions({ maxRatio: 3, today: now }),
    getMonthlySpend(MONTHS),
    getPersonalInflation(MONTHS),
    getUsualBasket(20),
  ]);
  return {
    receipts: silpo + atb,
    today: dayKey(now),
    due: predictions.filter((p) => p.runningLow).slice(0, 15),
    bars: buildMonthBars(spend, lastMonths(MONTHS, now)),
    inflation,
    basket: compareBasket(basket),
  };
}

function toSections(data: Data): { title: string; data: Row[] }[] {
  const { due, bars, inflation, basket } = data;
  const empty = (text: string): Row[] => [{ kind: 'empty', text }];
  return [
    {
      title: ti.runningLow,
      data: due.length ? due.map((item) => ({ kind: 'due', item })) : empty(ti.runningLowEmpty),
    },
    {
      title: ti.spendTitle,
      data: bars.some((b) => b.totalCents > 0) ? [{ kind: 'spend', bars }] : empty(ti.spendEmpty),
    },
    {
      title: ti.inflationTitle,
      data:
        inflation.change == null
          ? empty(ti.inflationEmpty)
          : [
              { kind: 'inflation', inflation },
              ...topMovers(inflation.items, 5).map((item): Row => ({ kind: 'mover', item })),
            ],
    },
    {
      title: ti.basketTitle,
      data: basket.comparable ? [{ kind: 'basket', basket }] : empty(ti.basketEmpty),
    },
  ];
}

export function InsightsScreen() {
  const [data, setData] = useState<Data | null>(null);
  const [history, setHistory] = useState<PriceHistoryState | null>(null);
  const { busy, msg, setMsg, run } = useAsyncAction();
  const loadRequest = useRef(0);
  const historyRequest = useRef(0);

  const load = useCallback(async () => {
    const request = ++loadRequest.current;
    const next = await loadInsights();
    if (request === loadRequest.current) setData(next);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch((e) => setMsg(e instanceof Error ? e.message : String(e)));
    }, [load, setMsg]),
  );

  const refresh = () =>
    run(async () => {
      const result = await syncAllReceipts();
      await load();
      setMsg(result.notes.join('\n'));
    });

  const openHistory = (name: string, title: string) => {
    const request = ++historyRequest.current;
    setHistory({ title, points: null });
    getPriceHistory(name).then(
      (points) => {
        if (request === historyRequest.current) setHistory({ title, points });
      },
      (e) => {
        if (request === historyRequest.current) {
          setHistory({ title, points: null, error: e instanceof Error ? e.message : String(e) });
        }
      },
    );
  };

  const closeHistory = () => {
    historyRequest.current += 1;
    setHistory(null);
  };

  const renderRow = ({ item: row }: { item: Row }) => {
    switch (row.kind) {
      case 'due': {
        const p = row.item;
        const today = data!.today;
        const inDays = daysBetween(today, p.dueDay);
        const tone = inDays < 0 ? colors.danger : inDays === 0 ? colors.warn : colors.success;
        return (
          <Pressable
            style={({ pressed }) => [
              styles.card,
              { borderLeftWidth: 4, borderLeftColor: tone },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            onPress={() => openHistory(p.name, p.displayName)}
          >
            <View style={styles.rowTop}>
              <Text style={styles.name} numberOfLines={2}>
                {p.displayName}
              </Text>
              <Text style={[styles.badge, { color: tone }]}>{ti.due(inDays)}</Text>
            </View>
            <Text style={styles.meta}>
              {ti.everyDays(p.gapDays)} · {ti.lastAgo(daysBetween(p.lastBoughtDay, today))}
            </Text>
            <Text style={styles.confidence}>{ti.confidence(p.confidence)}</Text>
          </Pressable>
        );
      }
      case 'spend':
        return (
          <View style={styles.card}>
            <SpendChart bars={row.bars} />
          </View>
        );
      case 'inflation': {
        const change = row.inflation.change!;
        return (
          <View style={styles.card}>
            <Text style={[styles.headline, { color: change > 0 ? colors.danger : colors.success }]}>
              {ti.inflationHeadline(formatPercent(change))}
            </Text>
            <Text style={styles.meta}>{ti.inflationBasis(row.inflation.itemCount)}</Text>
          </View>
        );
      }
      case 'mover': {
        const m = row.item;
        return (
          <Pressable
            style={({ pressed }) => [styles.card, pressed && styles.pressed]}
            accessibilityRole="button"
            onPress={() => openHistory(m.name, m.displayName)}
          >
            <View style={styles.rowTop}>
              <Text style={styles.name} numberOfLines={2}>
                {m.displayName}
              </Text>
              <Text style={[styles.badge, { color: m.change > 0 ? colors.danger : colors.success }]}>
                {formatPercent(m.change)}
              </Text>
            </View>
            <Text style={styles.meta}>
              <Text style={{ color: colors[m.store] }}>{t.stores[m.store]}</Text> ·{' '}
              {formatMoneyUah(m.firstPriceCents)} → {formatMoneyUah(m.lastPriceCents)}
            </Text>
          </Pressable>
        );
      }
      case 'basket': {
        const b = row.basket;
        return (
          <View style={styles.card}>
            <Text style={[styles.headline, b.cheaper !== 'equal' && { color: colors[b.cheaper!] }]}>
              {b.cheaper === 'equal'
                ? ti.basketEqual
                : ti.basketCheaper(t.stores[b.cheaper!], formatMoneyUah(b.diffCents))}
            </Text>
            <View style={styles.rowTop}>
              <Text style={[styles.total, { color: colors.silpo }]}>
                {t.stores.silpo}: {formatMoneyUah(b.silpoCents)}
              </Text>
              <Text style={[styles.total, { color: colors.atb }]}>
                {t.stores.atb}: {formatMoneyUah(b.atbCents)}
              </Text>
            </View>
            <Text style={styles.meta}>{ti.basketBasis(b.comparable, b.total)}</Text>
          </View>
        );
      }
      case 'empty':
        return <Text style={styles.empty}>{row.text}</Text>;
    }
  };

  return (
    <View style={styles.root}>
      <SectionList
        contentContainerStyle={styles.content}
        sections={data && data.receipts > 0 ? toSections(data) : []}
        keyExtractor={(row, i) =>
          row.kind === 'due' ? row.item.name : row.kind === 'mover' ? `${row.item.store}-${row.item.name}` : `${row.kind}-${i}`
        }
        renderItem={renderRow}
        renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={msg ? <Text style={styles.msg}>{msg}</Text> : undefined}
        ListEmptyComponent={
          !data ? (
            msg ? undefined : <ActivityIndicator color={colors.primary} />
          ) : (
            <View>
              <Text style={styles.headline}>{ti.emptyTitle}</Text>
              <Text style={styles.empty}>{ti.emptyHint}</Text>
              <Button label={ti.sync} busy={busy} onPress={refresh} />
              <Button variant="secondary" label={ti.loginSilpo} onPress={() => router.push('/silpo-setup')} />
              <Button variant="secondary" label={ti.loginAtb} onPress={() => router.push('/atb-setup')} />
            </View>
          )
        }
        refreshControl={<RefreshControl refreshing={busy} onRefresh={() => void refresh()} tintColor={colors.text} />}
      />
      <PriceHistorySheet state={history} onClose={closeHistory} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl, paddingBottom: 48 },
  section: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: spacing.sm, marginBottom: 10 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 10,
  },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.sm },
  name: { flex: 1, color: colors.text, fontWeight: '700' },
  badge: { fontWeight: '800', fontSize: 12 },
  meta: { ...textStyles.caption, marginTop: spacing.xs },
  confidence: { color: colors.muted, fontSize: 11, marginTop: 2 },
  pressed: { opacity: 0.7 },
  headline: { color: colors.text, fontSize: 20, fontWeight: '800', marginBottom: spacing.sm },
  total: { fontWeight: '700' },
  empty: { color: colors.muted, lineHeight: 20, marginBottom: spacing.lg },
  msg: { color: colors.info, marginBottom: spacing.md, fontSize: 12, lineHeight: 18 },
});
