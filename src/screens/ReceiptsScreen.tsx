import { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { listReceiptItems, listReceipts, type ReceiptItemRow, type ReceiptRow } from '../db/queries';
import { Button } from '../components/ui/Button';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { t } from '../i18n/uk';
import { syncAllReceipts } from '../sync/receipts';
import { colors, radius, spacing, tint } from '../theme';
import { formatDateUk } from '../util/formatDateUk';
import { formatMoneyUah } from '../util/units';

type ShopTab = 'all' | 'silpo' | 'atb';

const ReceiptCard = memo(function ReceiptCard({
  row,
  open,
  items,
  onToggle,
}: {
  row: ReceiptRow;
  open: boolean;
  /** null while loading (or when the card is closed). */
  items: ReceiptItemRow[] | null;
  onToggle: (id: number) => void;
}) {
  const accent = row.store === 'silpo' ? colors.silpo : colors.atb;
  return (
    <View style={[styles.card, { borderLeftColor: accent }]}>
      <Pressable
        onPress={() => onToggle(row.id)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <View style={styles.rowTop}>
          <Text style={[styles.shopBadge, { color: accent }]}>
            {row.store === 'silpo' ? t.stores.silpo : t.stores.atb}
          </Text>
          <Text style={styles.total}>{formatMoneyUah(row.total_cents)}</Text>
        </View>
        <Text style={styles.date}>{formatDateUk(row.bought_at)}</Text>
        <Text style={styles.meta}>{t.receipts.itemsMeta(row.item_count, open)}</Text>
      </Pressable>
      {open ? (
        !items ? (
          <ActivityIndicator color={colors.muted} />
        ) : items.length ? (
          items.map((it) => (
            <Text key={it.id} style={styles.item}>
              • {it.name}
              {it.qty != null ? ` × ${it.qty}` : ''}
              {it.unit_price_cents != null ? ` — ${formatMoneyUah(it.unit_price_cents)}` : ''}
            </Text>
          ))
        ) : (
          <Text style={styles.item}>{t.receipts.noItems}</Text>
        )
      ) : null}
    </View>
  );
});

const NO_ROWS: ReceiptRow[] = [];

export function ReceiptsScreen() {
  /** null until the first load: «no receipts» must not flash before it. */
  const [loaded, setLoaded] = useState<ReceiptRow[] | null>(null);
  const rows = loaded ?? NO_ROWS;
  const [tab, setTab] = useState<ShopTab>('all');
  const [openId, setOpenId] = useState<number | null>(null);
  const [items, setItems] = useState<ReceiptItemRow[] | null>(null);
  const { busy, msg, setMsg, run } = useAsyncAction();
  const openRef = useRef<number | null>(null);
  /** Bumped on every open/close so a slow item query can't fill another receipt. */
  const itemsRequest = useRef(0);

  const silpoCount = useMemo(() => rows.filter((r) => r.store === 'silpo').length, [rows]);
  const atbCount = useMemo(() => rows.filter((r) => r.store === 'atb').length, [rows]);
  const visible = useMemo(
    () => (tab === 'all' ? rows : rows.filter((r) => r.store === tab)),
    [rows, tab],
  );

  const load = useCallback(async () => {
    setLoaded(await listReceipts());
  }, []);

  const showError = useCallback(
    (e: unknown) => setMsg(e instanceof Error ? e.message : String(e)),
    [setMsg],
  );

  useFocusEffect(
    useCallback(() => {
      load().catch(showError);
    }, [load, showError]),
  );

  const open = useCallback((id: number | null) => {
    openRef.current = id;
    setOpenId(id);
    setItems(null);
    return ++itemsRequest.current;
  }, []);

  const toggle = useCallback(
    (id: number) => {
      if (openRef.current === id) {
        open(null);
        return;
      }
      const request = open(id);
      listReceiptItems(id).then(
        (next) => {
          if (request === itemsRequest.current) setItems(next);
        },
        (e) => {
          if (request !== itemsRequest.current) return;
          open(null);
          showError(e);
        },
      );
    },
    [open, showError],
  );

  const refresh = () =>
    run(async () => {
      const result = await syncAllReceipts();
      await load();
      setMsg(result.notes.join('\n'));
    });

  const renderItem = useCallback(
    ({ item }: { item: ReceiptRow }) => (
      <ReceiptCard
        row={item}
        open={openId === item.id}
        items={openId === item.id ? items : null}
        onToggle={toggle}
      />
    ),
    [openId, items, toggle],
  );

  const emptyText =
    tab === 'atb' ? t.receipts.emptyAtb : tab === 'silpo' ? t.receipts.emptySilpo : t.receipts.emptyAll;

  const header = (
    <>
      <Text style={styles.sub}>{t.receipts.subtitle}</Text>

      <View style={styles.tabs}>
        {(
          [
            { id: 'all' as const, label: t.receipts.all(rows.length) },
            { id: 'silpo' as const, label: `${t.stores.silpo} (${silpoCount})` },
            { id: 'atb' as const, label: `${t.stores.atb} (${atbCount})` },
          ] as const
        ).map((tabItem) => {
          const active = tab === tabItem.id;
          const accent =
            tabItem.id === 'silpo' ? colors.silpo : tabItem.id === 'atb' ? colors.atb : colors.primary;
          return (
            <Pressable
              key={tabItem.id}
              onPress={() => {
                setTab(tabItem.id);
                open(null);
              }}
              style={({ pressed }) => [
                styles.tab,
                active && { backgroundColor: tint(accent), borderColor: accent },
                pressed && styles.pressed,
              ]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.tabText, active && { color: accent }]}>{tabItem.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Button label={t.receipts.syncNow} busy={busy} onPress={refresh} style={styles.syncBtn} />
      {msg ? <Text style={styles.msg}>{msg}</Text> : null}
    </>
  );

  return (
    <FlatList
      style={styles.root}
      contentContainerStyle={styles.content}
      data={visible}
      keyExtractor={(r) => String(r.id)}
      renderItem={renderItem}
      ListHeaderComponent={header}
      ListEmptyComponent={loaded ? <Text style={styles.empty}>{emptyText}</Text> : undefined}
      refreshControl={<RefreshControl refreshing={busy} onRefresh={() => void refresh()} tintColor={colors.text} />}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl, paddingBottom: 48 },
  sub: { color: colors.muted, marginBottom: 14, lineHeight: 20 },
  tabs: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  tab: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  tabText: { color: colors.muted, fontWeight: '700', fontSize: 12 },
  pressed: { opacity: 0.7 },
  syncBtn: { marginBottom: 10 },
  msg: { color: colors.info, marginBottom: 14, fontSize: 12, lineHeight: 18 },
  empty: { color: colors.muted, lineHeight: 20, marginTop: spacing.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 4,
    padding: 14,
    marginBottom: 10,
  },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.xs },
  shopBadge: { fontWeight: '800', fontSize: 12 },
  date: { color: colors.text, fontWeight: '700', marginBottom: 2 },
  total: { color: colors.text, fontWeight: '700' },
  meta: { color: colors.muted, fontSize: 12, marginBottom: 6 },
  item: { color: colors.text, fontSize: 13, lineHeight: 20, marginTop: 2 },
});
