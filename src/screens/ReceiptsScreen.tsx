import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { listReceiptItems, listReceipts, type ReceiptItemRow, type ReceiptRow } from '../db/queries';
import { t } from '../i18n/uk';
import { syncAllReceipts } from '../sync/receipts';
import { colors, radius, spacing, textStyles } from '../theme';
import { formatDateUk } from '../util/formatDateUk';
import { formatMoneyUah } from '../util/units';

type ShopTab = 'all' | 'silpo' | 'atb';

function ReceiptCard({
  row,
  open,
  items,
  onToggle,
}: {
  row: ReceiptRow;
  open: boolean;
  items: ReceiptItemRow[];
  onToggle: () => void;
}) {
  const accent = row.store === 'silpo' ? colors.silpo : colors.atb;
  return (
    <View style={[styles.card, { borderLeftColor: accent }]}>
      <Pressable onPress={onToggle}>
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
        items.length ? (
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
}

export function ReceiptsScreen() {
  const [rows, setRows] = useState<ReceiptRow[]>([]);
  const [tab, setTab] = useState<ShopTab>('all');
  const [openId, setOpenId] = useState<number | null>(null);
  const [items, setItems] = useState<ReceiptItemRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const silpoCount = useMemo(() => rows.filter((r) => r.store === 'silpo').length, [rows]);
  const atbCount = useMemo(() => rows.filter((r) => r.store === 'atb').length, [rows]);
  const visible = useMemo(() => {
    if (tab === 'silpo') return rows.filter((r) => r.store === 'silpo');
    if (tab === 'atb') return rows.filter((r) => r.store === 'atb');
    return rows;
  }, [rows, tab]);

  const load = useCallback(async () => {
    setRows(await listReceipts(300));
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const toggle = async (id: number) => {
    if (openId === id) {
      setOpenId(null);
      setItems([]);
      return;
    }
    setOpenId(id);
    setItems(await listReceiptItems(id));
  };

  const refresh = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const result = await syncAllReceipts();
      await load();
      setMsg(result.notes.join('\n'));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const emptyText =
    tab === 'atb' ? t.receipts.emptyAtb : tab === 'silpo' ? t.receipts.emptySilpo : t.receipts.emptyAll;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={busy} onRefresh={refresh} tintColor={colors.text} />}
    >
      <Text style={styles.title}>{t.receipts.title}</Text>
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
            tabItem.id === 'silpo' ? colors.silpo : tabItem.id === 'atb' ? colors.atb : colors.ok;
          return (
            <Pressable
              key={tabItem.id}
              onPress={() => {
                setTab(tabItem.id);
                setOpenId(null);
                setItems([]);
              }}
              style={[styles.tab, active && { backgroundColor: accent + '33', borderColor: accent }]}
            >
              <Text style={[styles.tabText, active && { color: accent }]}>{tabItem.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Pressable style={styles.syncBtn} onPress={refresh} disabled={busy}>
        {busy ? (
          <ActivityIndicator color="#111" />
        ) : (
          <Text style={styles.syncBtnText}>{t.receipts.syncNow}</Text>
        )}
      </Pressable>
      {msg ? <Text style={styles.msg}>{msg}</Text> : null}

      {visible.length === 0 ? (
        <Text style={styles.empty}>{emptyText}</Text>
      ) : (
        visible.map((r) => (
          <ReceiptCard
            key={r.id}
            row={r}
            open={openId === r.id}
            items={openId === r.id ? items : []}
            onToggle={() => void toggle(r.id)}
          />
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl, paddingBottom: 48 },
  title: { ...textStyles.title, marginBottom: 6 },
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
  syncBtn: {
    backgroundColor: colors.ok,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
    marginBottom: 10,
  },
  syncBtnText: { color: '#111', fontWeight: '800' },
  msg: { color: colors.warn, marginBottom: 14, fontSize: 12, lineHeight: 18 },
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
