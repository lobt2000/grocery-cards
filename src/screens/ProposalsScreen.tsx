import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  TextInput,
  View,
  type ListRenderItem,
  type ListViewToken,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { AlternativesSheet, type PickerState } from '../components/proposals/AlternativesSheet';
import { salesEmptyText, salesStatusText, updatedText } from '../components/proposals/display';
import {
  applyPicks,
  dropExpired,
  effectiveVerdict,
  filterItems,
  filterSales,
  oftenSlot,
  visibleSales,
  type SalesFilter,
  type Slot,
} from '../components/proposals/logic';
import { MineRow } from '../components/proposals/MineRow';
import { NotifySettingsBox } from '../components/proposals/NotifySettingsBox';
import { OftenCard } from '../components/proposals/OftenCard';
import { PriceAlertSheet } from '../components/proposals/PriceAlertSheet';
import { SaleCard } from '../components/proposals/SaleCard';
import { SalesFilterChips } from '../components/proposals/SalesFilterChips';
import { StatusRow } from '../components/proposals/StatusRow';
import { styles } from '../components/proposals/styles';
import { Toast } from '../components/proposals/Toast';
import { useItemImages } from '../hooks/useItemImages';
import { matchImage, preferExact } from '../sync/itemImages';
import { usePriceAlerts } from '../hooks/usePriceAlerts';
import { useProposals } from '../hooks/useProposals';
import type { ItemStat } from '../db/frequency';
import { dayKey } from '../db/insightsMath';
import { t } from '../i18n/uk';
import type { CatalogVariant, SaleMatch } from '../sync/saleMatches';
import type { StoreId } from '../sync/saleMatches/types';
import { colors } from '../theme';

const TABS = ['sales', 'often', 'mine'] as const;
type Tab = (typeof TABS)[number];
type Row =
  | { type: 'sale'; key: string; match: SaleMatch; imageUrl: string | null }
  | {
      type: 'often';
      key: string;
      item: ItemStat;
      silpo: Slot;
      atb: Slot;
      bestShop: StoreId | null;
      imageUrl: string | null;
    }
  | { type: 'mine'; key: string; item: ItemStat; imageUrl: string | null };

/** Пошук з'являється, коли список довгий. */
const SEARCH_FROM = 10;

const keyExtractor = (row: Row) => row.key;

const ALL_SALES: SalesFilter = { store: 'all', inStore: false };

export function ProposalsScreen() {
  const {
    matches,
    often,
    allItems,
    oftenPrices,
    picks,
    pickVariant,
    onStar,
    onBookmark,
    onRemove,
    busy,
    pricingBusy,
    msg,
    overrides,
    toast,
    hideToast,
    showToast,
    onVerdict,
    scanOffers,
    ensureSales,
    builtAt,
    loadOftenPrices,
  } = useProposals();
  const { images, ensure, ensureVisible, fill } = useItemImages();
  const [filter, setFilter] = useState<SalesFilter>(ALL_SALES);
  const priceAlerts = usePriceAlerts(showToast);
  const { alertFor, open: openAlert } = priceAlerts;
  const [tab, setTab] = useState<Tab>('sales');
  const [query, setQuery] = useState('');
  const [picker, setPicker] = useState<PickerState | null>(null);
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
    if (linkedTab && TABS.includes(linkedTab)) setTab(linkedTab);
  }
  useEffect(() => {
    if (!linkedTab) return;
    if (linkedTab === 'often') void loadOftenPrices();
    // Notification tap (often a cold start): show the saved list, refresh it if stale.
    if (linkedTab === 'sales') void ensureSales();
    router.setParams({ tab: undefined });
  }, [linkedTab, ensureSales, loadOftenPrices]);

  // Day key for sale dates; a new value only when the day changes, so cards stay memoized.
  const today = dayKey(new Date());

  const visible = useMemo(() => visibleSales(matches, overrides), [matches, overrides]);
  const sales = useMemo(
    () => dropExpired(visible.map((m) => applyPicks(m, picks, overrides)), today),
    [visible, picks, overrides, today],
  );
  const filtered = useMemo(() => filterSales(sales, filter), [sales, filter]);
  const counts = useMemo(() => {
    const count = (store: SalesFilter['store']) =>
      filterSales(sales, { store, inStore: filter.inStore }).length;
    return { all: count('all'), silpo: count('silpo'), atb: count('atb') };
  }, [sales, filter.inStore]);

  // One picture per item in every tab: «Часто» and «Акції» items now, «Мої» as rows come into view.
  useEffect(() => ensure(often), [often, ensure]);
  // «Мої» відкрито: решта картинок шукається у фоні, коли видимим рядкам нічого не треба
  useEffect(() => fill(tab === 'mine' ? allItems : []), [tab, allItems, fill]);
  useEffect(() => {
    const norms = new Set(sales.map((m) => m.itemNorm));
    ensure(allItems.filter((i) => norms.has(i.norm_name)));
  }, [sales, allItems, ensure]);
  const ensureVisibleRef = useRef(ensureVisible);
  useEffect(() => {
    ensureVisibleRef.current = ensureVisible;
  }, [ensureVisible]);
  // FlatList rejects a new callback or config after the first render, so both are created once.
  // minimumViewTime: a fast fling doesn't queue every row it passes.
  const [viewability] = useState(() => ({ itemVisiblePercentThreshold: 30, minimumViewTime: 400 }));
  const [onViewableItemsChanged] = useState(
    () =>
      ({ viewableItems }: { viewableItems: ListViewToken[] }) => {
        const items = viewableItems.flatMap((v) => {
          const row = v.item as Row | undefined;
          return row?.type === 'mine' ? [row.item] : [];
        });
        // Called with [] on other tabs too, so «Мої» rows still queued are dropped.
        ensureVisibleRef.current(items);
      },
  );

  // Slots apart from pictures: a picture arriving must not rebuild every «Часто» card.
  const oftenSlots = useMemo(
    () =>
      tab === 'often'
        ? often.map((item) => {
            const price = oftenPrices.get(item.norm_name);
            return {
              item,
              silpo: oftenSlot(item.norm_name, price, 'silpo', picks, overrides),
              atb: oftenSlot(item.norm_name, price, 'atb', picks, overrides),
              bestShop: price?.bestShop ?? null,
            };
          })
        : [],
    [tab, often, oftenPrices, picks, overrides],
  );

  const rows = useMemo<Row[]>(() => {
    if (tab === 'sales') {
      return filtered.map((match) => ({
        type: 'sale',
        key: `sale|${match.itemNorm ?? `${match.itemName}-${match.productKey ?? ''}`}`,
        match,
        imageUrl: (match.itemNorm ? images.get(match.itemNorm) : null) ?? matchImage(match),
      }));
    }
    if (tab === 'often') {
      return oftenSlots.map(({ item, silpo, atb, bestShop }) => ({
        type: 'often',
        key: `often|${item.norm_name}`,
        item,
        silpo,
        atb,
        bestShop,
        imageUrl:
          images.get(item.norm_name) ??
          preferExact([
            { url: silpo.imageUrl, substitute: silpo.substitute },
            { url: atb.imageUrl, substitute: atb.substitute },
          ]),
      }));
    }
    return filterItems(allItems, query).map((item) => {
      const price = oftenPrices.get(item.norm_name);
      const variants = [...(price?.silpoVariants ?? []), ...(price?.atbVariants ?? [])];
      return {
        type: 'mine',
        key: `mine|${item.norm_name}`,
        item,
        imageUrl:
          images.get(item.norm_name) ??
          preferExact(variants.map((v) => ({ url: v.imageUrl, substitute: v.substitute }))),
      };
    });
  }, [tab, filtered, oftenSlots, allItems, query, oftenPrices, images]);

  const pickFromSale = useCallback((m: SaleMatch, store: StoreId) => {
    if (!m.itemNorm) return;
    setPicker({
      itemNorm: m.itemNorm,
      store,
      alternatives: m[`${store}Alternatives`] ?? [],
      selectedKey: m[`${store}ExternalKey`] ?? null,
    });
  }, []);

  const pickFromOften = useCallback((itemNorm: string, store: StoreId, slot: Slot) => {
    setPicker({ itemNorm, store, alternatives: slot.alternatives, selectedKey: slot.externalKey });
  }, []);

  const closePicker = useCallback(() => setPicker(null), []);
  const selectVariant = useCallback(
    (variant: CatalogVariant) => {
      if (picker) pickVariant(picker.itemNorm, variant);
      setPicker(null);
    },
    [picker, pickVariant],
  );

  const renderItem = useCallback<ListRenderItem<Row>>(
    ({ item: row }) => {
      switch (row.type) {
        case 'sale': {
          const m = row.match;
          return (
            <SaleCard
              match={m}
              imageUrl={row.imageUrl}
              today={today}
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
              onCopied={showToast}
              onVerdict={onVerdict}
              onPick={pickFromSale}
              alertCents={alertFor(m)}
              onAlert={openAlert}
            />
          );
        }
        case 'often':
          return (
            <OftenCard
              item={row.item}
              imageUrl={row.imageUrl}
              today={today}
              silpo={row.silpo}
              atb={row.atb}
              bestShop={row.bestShop}
              pricingBusy={pricingBusy}
              onCopied={showToast}
              onVerdict={onVerdict}
              onPick={pickFromOften}
              onBookmark={onBookmark}
              onRemove={onRemove}
            />
          );
        case 'mine':
          return (
            <MineRow item={row.item} imageUrl={row.imageUrl} onCopied={showToast} onStar={onStar} />
          );
      }
    },
    [
      today,
      overrides,
      pricingBusy,
      showToast,
      onVerdict,
      pickFromSale,
      pickFromOften,
      onBookmark,
      onRemove,
      onStar,
      alertFor,
      openAlert,
    ],
  );

  const tabLabel: Record<Tab, string> = {
    sales: t.proposals.tabSales(sales.length),
    often: t.proposals.tabOften(often.length),
    mine: t.proposals.tabMine(allItems.length),
  };
  const emptyText: Record<Tab, string> = {
    sales: salesEmptyText(busy, sales.length > 0),
    often: t.proposals.emptyOften,
    mine: allItems.length ? t.proposals.nothingFound : t.proposals.emptyMine,
  };

  const now = new Date();
  const statusText =
    tab === 'sales'
      ? salesStatusText(builtAt, sales.length, busy, now)
      : pricingBusy
        ? t.proposals.pricing
        : updatedText(builtAt, now);

  // Елемент, а не компонент: інакше поле пошуку губить фокус на кожній літері.
  const header = (
    <>
      <View style={styles.tabs}>
        {TABS.map((key) => (
          <Pressable
            key={key}
            style={({ pressed }) => [styles.tab, tab === key && styles.tabOn, pressed && styles.pressed]}
            onPress={() => selectTab(key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === key }}
          >
            <Text style={[styles.tabText, tab === key && styles.tabTextOn]}>{tabLabel[key]}</Text>
          </Pressable>
        ))}
      </View>

      {tab !== 'mine' ? (
        <StatusRow
          text={statusText}
          busy={busy || (tab === 'often' && pricingBusy)}
          onRefresh={() => void scanOffers()}
        />
      ) : null}
      {msg ? <Text style={styles.msg}>{msg}</Text> : null}
      {tab === 'sales' && sales.length ? (
        <SalesFilterChips value={filter} onChange={setFilter} counts={counts} />
      ) : null}
      {tab === 'mine' ? (
        <>
          <Text style={styles.sub}>{t.proposals.mineHint}</Text>
          {allItems.length > SEARCH_FROM ? (
            <TextInput
              style={styles.search}
              value={query}
              onChangeText={setQuery}
              placeholder={t.proposals.searchMine}
              placeholderTextColor={colors.muted}
              autoCorrect={false}
              clearButtonMode="while-editing"
              returnKeyType="search"
            />
          ) : null}
        </>
      ) : null}
      <NotifySettingsBox priceAlerts={priceAlerts.list} onEditAlert={priceAlerts.openSaved} />
      {rows.length ? <Text style={styles.copyHint}>{t.proposals.copyHintOnce}</Text> : null}
    </>
  );

  return (
    <View style={styles.root}>
      <FlatList
        data={rows}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={<Text style={styles.empty}>{emptyText[tab]}</Text>}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={busy} onRefresh={scanOffers} tintColor={colors.text} />
        }
        keyboardShouldPersistTaps="handled"
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewability}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
      />
      <AlternativesSheet picker={picker} onSelect={selectVariant} onClose={closePicker} />
      <PriceAlertSheet
        key={priceAlerts.target?.key ?? 'closed'}
        target={priceAlerts.target}
        onSave={(target, cents) => void priceAlerts.save(target, cents)}
        onRemove={(target) => void priceAlerts.remove(target)}
        onClose={priceAlerts.close}
      />
      <Toast toast={toast} onHide={hideToast} />
    </View>
  );
}
