import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  TextInput,
  View,
  type ListRenderItem,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button } from '../components/ui/Button';
import { AlternativesSheet, type PickerState } from '../components/proposals/AlternativesSheet';
import {
  applyPicks,
  effectiveVerdict,
  filterItems,
  oftenSlot,
  visibleSales,
  type Slot,
} from '../components/proposals/logic';
import { MineRow } from '../components/proposals/MineRow';
import { NotifySettingsBox } from '../components/proposals/NotifySettingsBox';
import { OftenCard } from '../components/proposals/OftenCard';
import { PriceAlertSheet } from '../components/proposals/PriceAlertSheet';
import { SaleCard } from '../components/proposals/SaleCard';
import { styles } from '../components/proposals/styles';
import { Toast } from '../components/proposals/Toast';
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
  | { type: 'sale'; key: string; match: SaleMatch }
  | {
      type: 'often';
      key: string;
      item: ItemStat;
      silpo: Slot;
      atb: Slot;
      bestShop: StoreId | null;
    }
  | { type: 'mine'; key: string; item: ItemStat; imageUrl: string | null };

/** Пошук з'являється, коли список довгий. */
const SEARCH_FROM = 10;

const keyExtractor = (row: Row) => row.key;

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
    setMsg,
    overrides,
    toast,
    hideToast,
    showToast,
    onVerdict,
    scanOffers,
    ensureSales,
    loadOftenPrices,
  } = useProposals();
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
    if (linkedTab === 'sales') ensureSales();
    router.setParams({ tab: undefined });
  }, [linkedTab, ensureSales, loadOftenPrices]);

  const visible = useMemo(() => visibleSales(matches, overrides), [matches, overrides]);
  const sales = useMemo(
    () => visible.map((m) => applyPicks(m, picks, overrides)),
    [visible, picks, overrides],
  );

  const rows = useMemo<Row[]>(() => {
    if (tab === 'sales') {
      return sales.map((match) => ({
        type: 'sale',
        key: `sale|${match.itemNorm ?? `${match.itemName}-${match.productKey ?? ''}`}`,
        match,
      }));
    }
    if (tab === 'often') {
      return often.map((item) => {
        const price = oftenPrices.get(item.norm_name);
        return {
          type: 'often',
          key: `often|${item.norm_name}`,
          item,
          silpo: oftenSlot(item.norm_name, price, 'silpo', picks, overrides),
          atb: oftenSlot(item.norm_name, price, 'atb', picks, overrides),
          bestShop: price?.bestShop ?? null,
        };
      });
    }
    return filterItems(allItems, query).map((item) => {
      const price = oftenPrices.get(item.norm_name);
      const image = [...(price?.silpoVariants ?? []), ...(price?.atbVariants ?? [])].find(
        (v) => v.imageUrl,
      );
      return {
        type: 'mine',
        key: `mine|${item.norm_name}`,
        item,
        imageUrl: image?.imageUrl ?? null,
      };
    });
  }, [tab, sales, often, allItems, query, oftenPrices, picks, overrides]);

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

  // Day key for sale dates; a new value only when the day changes, so cards stay memoized.
  const today = dayKey(new Date());

  const renderItem = useCallback<ListRenderItem<Row>>(
    ({ item: row }) => {
      switch (row.type) {
        case 'sale': {
          const m = row.match;
          return (
            <SaleCard
              match={m}
              imageUrl={m.silpoImageUrl ?? m.atbImageUrl}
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
              onCopied={setMsg}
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
              imageUrl={row.silpo.imageUrl ?? row.atb.imageUrl}
              today={today}
              silpo={row.silpo}
              atb={row.atb}
              bestShop={row.bestShop}
              pricingBusy={pricingBusy}
              onCopied={setMsg}
              onVerdict={onVerdict}
              onPick={pickFromOften}
              onBookmark={onBookmark}
              onRemove={onRemove}
            />
          );
        case 'mine':
          return (
            <MineRow item={row.item} imageUrl={row.imageUrl} onCopied={setMsg} onStar={onStar} />
          );
      }
    },
    [
      today,
      overrides,
      pricingBusy,
      setMsg,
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
    sales: t.proposals.emptySales,
    often: t.proposals.emptyOften,
    mine: allItems.length ? t.proposals.nothingFound : t.proposals.emptyMine,
  };

  // Елемент, а не компонент: інакше поле пошуку губить фокус на кожній літері.
  const header = (
    <>
      <Text style={styles.sub}>{t.proposals.subtitle}</Text>
      <NotifySettingsBox priceAlerts={priceAlerts.list} onEditAlert={priceAlerts.openSaved} />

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
      ) : (
        <Button label={t.proposals.reload} busy={busy} onPress={scanOffers} style={styles.reload} />
      )}
      {msg ? <Text style={styles.msg}>{msg}</Text> : null}
      {pricingBusy && tab === 'often' ? (
        <View style={styles.pricingRow}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.hint}>{t.proposals.pricing}</Text>
        </View>
      ) : null}
      {tab !== 'mine' && rows.length ? (
        <Text style={styles.sub}>{t.proposals.variantsHint}</Text>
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
        ListEmptyComponent={<Text style={styles.empty}>{emptyText[tab]}</Text>}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={busy} onRefresh={scanOffers} tintColor={colors.text} />
        }
        keyboardShouldPersistTaps="handled"
        removeClippedSubviews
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
