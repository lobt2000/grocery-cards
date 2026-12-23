import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  View,
  type ListRenderItem,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  buildOftenRows,
  effectiveVerdict,
  visibleSales,
  type OftenRow,
} from '../components/proposals/logic';
import { NotifySettingsBox } from '../components/proposals/NotifySettingsBox';
import { OftenFoot, OftenHead, OftenShopTitle, OftenVariant } from '../components/proposals/OftenRows';
import { SaleCard } from '../components/proposals/SaleCard';
import { styles } from '../components/proposals/styles';
import { Toast } from '../components/proposals/Toast';
import { useProposals } from '../hooks/useProposals';
import { t } from '../i18n/uk';
import type { SaleMatch } from '../sync/saleMatches';
import { colors } from '../theme';

type Tab = 'sales' | 'often';
type Row = OftenRow | { type: 'sale'; key: string; match: SaleMatch };

const keyExtractor = (row: Row) => row.key;

export function ProposalsScreen() {
  const {
    matches,
    top,
    oftenPrices,
    busy,
    pricingBusy,
    msg,
    setMsg,
    overrides,
    toast,
    hideToast,
    onVerdict,
    scanOffers,
    loadOftenPrices,
  } = useProposals();
  const [tab, setTab] = useState<Tab>('sales');
  const params = useLocalSearchParams<{ tab?: Tab }>();

  const selectTab = useCallback(
    (next: Tab) => {
      setTab(next);
      if (next === 'often') void loadOftenPrices();
    },
    [loadOftenPrices],
  );

  // Перехід за посиланням / тапом по сповіщенню. Параметр скидаємо, щоб наступний тап спрацював.
  const linkedTab = params.tab;
  const [seenLink, setSeenLink] = useState<Tab | undefined>(undefined);
  if (linkedTab !== seenLink) {
    setSeenLink(linkedTab);
    if (linkedTab === 'sales' || linkedTab === 'often') setTab(linkedTab);
  }
  useEffect(() => {
    if (!linkedTab) return;
    if (linkedTab === 'often') void loadOftenPrices();
    // Notification tap (often a cold start): matches live only in memory, so scan instead of
    // showing an empty "Акції" list under an "N items on sale" notification.
    if (linkedTab === 'sales' && matches.length === 0) void scanOffers();
    router.setParams({ tab: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per link, not per match change
  }, [linkedTab, loadOftenPrices]);

  const sales = useMemo(() => visibleSales(matches, overrides), [matches, overrides]);
  const rows = useMemo<Row[]>(
    () =>
      tab === 'sales'
        ? sales.map((match) => ({
            type: 'sale',
            key: `sale|${match.itemNorm ?? `${match.itemName}-${match.productKey ?? ''}`}`,
            match,
          }))
        : buildOftenRows(top, oftenPrices, overrides),
    [tab, sales, top, oftenPrices, overrides],
  );

  const renderItem = useCallback<ListRenderItem<Row>>(
    ({ item: row }) => {
      switch (row.type) {
        case 'sale': {
          const m = row.match;
          return (
            <SaleCard
              match={m}
              silpoVerdict={effectiveVerdict(
                overrides,
                m.itemNorm,
                'silpo',
                m.silpoExternalKey,
                m.silpoConfirmed,
              )}
              atbVerdict={effectiveVerdict(
                overrides,
                m.itemNorm,
                'atb',
                m.atbExternalKey,
                m.atbConfirmed,
              )}
              onCopied={setMsg}
              onVerdict={onVerdict}
            />
          );
        }
        case 'head':
          return <OftenHead item={row.item} onCopied={setMsg} />;
        case 'shop':
          return (
            <OftenShopTitle
              store={row.store}
              count={row.count}
              itemName={row.itemName}
              pricingBusy={pricingBusy}
            />
          );
        case 'variant':
          return (
            <OftenVariant
              itemNorm={row.itemNorm}
              variant={row.variant}
              verdict={row.verdict}
              onVerdict={onVerdict}
            />
          );
        case 'foot':
          return <OftenFoot />;
      }
    },
    [overrides, pricingBusy, setMsg, onVerdict],
  );

  const header = (
    <>
      <Text style={styles.title}>{t.proposals.title}</Text>
      <Text style={styles.sub}>{t.proposals.subtitle}</Text>
      <NotifySettingsBox />

      <View style={styles.tabs}>
        {(['sales', 'often'] as const).map((key) => (
          <Pressable
            key={key}
            style={[styles.tab, tab === key && styles.tabOn]}
            onPress={() => selectTab(key)}
          >
            <Text style={[styles.tabText, tab === key && styles.tabTextOn]}>
              {key === 'sales'
                ? t.proposals.tabSales(sales.length)
                : t.proposals.tabOften(top.length)}
            </Text>
          </Pressable>
        ))}
      </View>

      <Pressable style={styles.reload} onPress={scanOffers} disabled={busy}>
        {busy ? (
          <ActivityIndicator color="#111" />
        ) : (
          <Text style={styles.reloadText}>{t.proposals.reload}</Text>
        )}
      </Pressable>
      {msg ? <Text style={styles.msg}>{msg}</Text> : null}
      {pricingBusy ? (
        <View style={styles.pricingRow}>
          <ActivityIndicator color={colors.ok} />
          <Text style={styles.hint}>{t.proposals.pricing}</Text>
        </View>
      ) : null}
    </>
  );

  return (
    <View style={styles.root}>
      <FlatList
        data={rows}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {tab === 'sales' ? t.proposals.emptySales : t.proposals.emptyOften}
          </Text>
        }
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={busy} onRefresh={scanOffers} tintColor={colors.text} />
        }
        removeClippedSubviews
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
      />
      <Toast toast={toast} onHide={hideToast} />
    </View>
  );
}
