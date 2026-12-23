import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { loadOftenBuyCache } from '../db/oftenBuyCache';
import {
  listAllItems,
  listOftenBuyItems,
  removeFromOftenBuy,
  toggleItemBookmark,
  toggleItemStar,
  type ItemStat,
} from '../db/frequency';
import { t } from '../i18n/uk';
import {
  buildSaleMatches,
  fillOftenBuyPrices,
  loadCachedOftenBuyPrices,
  type CatalogVariant,
  type OftenBuyPrice,
  type SaleMatch,
} from '../sync/saleMatches';
import { colors, radius, spacing, textStyles } from '../theme';
import { exclusiveStoreForName } from '../util/storeBrands';
import { formatMoneyUah } from '../util/units';

function money(cents: number | null): string {
  return formatMoneyUah(cents);
}

function variantCompareCents(v: CatalogVariant): number | null {
  if (v.byWeight && v.pricePerKgCents != null) return v.pricePerKgCents;
  return v.priceCents;
}

function variantCompareOld(v: CatalogVariant): number | null {
  if (v.byWeight && v.oldPricePerKgCents != null) return v.oldPricePerKgCents;
  return v.oldPriceCents;
}

function applyVariantOverride(m: SaleMatch, shop: 'silpo' | 'atb', v: CatalogVariant): SaleMatch {
  const price = variantCompareCents(v);
  const old = variantCompareOld(v);
  const unit =
    v.byWeight && v.pricePerKgCents != null ? '₴/кг' : v.unitLabel || null;
  if (shop === 'silpo') {
    return {
      ...m,
      silpoOffer: v.name,
      silpoPriceCents: price,
      silpoOldPriceCents: old,
      silpoOnSale: v.onSale || (price != null && old != null && old > price),
      silpoImageUrl: v.imageUrl,
      silpoUnitLabel: unit,
      silpoSubstitute: true,
      bestShop:
        price != null && m.atbPriceCents != null
          ? price < m.atbPriceCents
            ? 'silpo'
            : m.atbPriceCents < price
              ? 'atb'
              : 'silpo'
          : price != null
            ? 'silpo'
            : m.bestShop,
    };
  }
  return {
    ...m,
    atbOffer: v.name,
    atbPriceCents: price,
    atbOldPriceCents: old,
    atbOnSale: v.onSale || (price != null && old != null && old > price),
    atbImageUrl: v.imageUrl,
    atbUnitLabel: unit,
    atbSubstitute: true,
    bestShop:
      price != null && m.silpoPriceCents != null
        ? price < m.silpoPriceCents
          ? 'atb'
          : m.silpoPriceCents < price
            ? 'silpo'
            : 'atb'
        : price != null
          ? 'atb'
          : m.bestShop,
  };
}

function saveLine(m: SaleMatch): string | null {
  const last = m.lastPriceCents;
  if (last == null) return null;
  const candidates: { shop: string; price: number }[] = [];
  if (m.silpoOnSale && m.silpoPriceCents != null) {
    candidates.push({ shop: 'Сільпо', price: m.silpoPriceCents });
  }
  if (m.atbOnSale && m.atbPriceCents != null) {
    candidates.push({ shop: 'АТБ', price: m.atbPriceCents });
  }
  const best = candidates.filter((c) => c.price < last).sort((a, b) => a.price - b.price)[0];
  if (!best) return null;
  const save = ((last - best.price) / 100).toFixed(0);
  return `Економія ~${save} ₴ у ${best.shop} порівняно з останньою покупкою`;
}

function shopUnavailableReason(
  itemName: string,
  shop: 'silpo' | 'atb',
  hasPrice: boolean,
): string | null {
  if (hasPrice) return null;
  const exclusive = exclusiveStoreForName(itemName);
  if (exclusive != null && exclusive !== shop) return t.proposals.noAnalog;
  return null;
}

function ShopPriceBox({
  shop,
  onSale,
  priceCents,
  oldPriceCents,
  accent,
  unavailableReason,
  imageUrl,
  unitLabel,
  substitute,
  canPick,
  productName,
  onPress,
}: {
  shop: string;
  onSale: boolean;
  priceCents: number | null;
  oldPriceCents: number | null;
  accent: string;
  unavailableReason?: string | null;
  imageUrl?: string | null;
  unitLabel?: string | null;
  substitute?: boolean;
  canPick?: boolean;
  productName?: string | null;
  onPress?: () => void;
}) {
  const hasLive = priceCents != null;
  const statusBits = [
    shop,
    substitute ? t.proposals.otherBrand : null,
    onSale && hasLive ? 'АКЦІЯ' : hasLive ? 'зараз' : null,
  ].filter(Boolean);

  const body = (
    <>
      {imageUrl ? (
        <Image source={{ uri: imageUrl }} style={styles.saleImg} resizeMode="contain" />
      ) : (
        <View style={[styles.saleImg, styles.saleImgEmpty]}>
          <Text style={styles.saleImgLetter}>{shop.charAt(0)}</Text>
        </View>
      )}
      <Text style={[styles.shop, { color: accent }]}>{statusBits.join(' · ')}</Text>
      {productName ? (
        <Text style={styles.slotName} numberOfLines={2}>
          {productName}
        </Text>
      ) : null}
      <Text style={styles.price}>
        {money(priceCents)}
        {hasLive && unitLabel === '₴/кг' ? ' / кг' : ''}
      </Text>
      {onSale && hasLive && oldPriceCents != null && oldPriceCents > priceCents! ? (
        <Text style={styles.was}>
          {money(oldPriceCents)}
          {unitLabel === '₴/кг' ? '/кг' : ''}
        </Text>
      ) : (
        <Text style={styles.offerMuted}>
          {hasLive
            ? onSale
              ? 'промо'
              : substitute
                ? t.proposals.otherBrand
                : (unitLabel ?? 'каталог')
            : unavailableReason
              ? unavailableReason
              : 'немає збігу'}
        </Text>
      )}
      {canPick ? (
        <View style={[styles.pickChip, { borderColor: accent, backgroundColor: accent + '33' }]}>
          <Text style={[styles.pickChipText, { color: accent }]}>{t.proposals.tapToChoose}</Text>
        </View>
      ) : null}
    </>
  );

  const boxStyle = [
    styles.priceBox,
    onSale && hasLive
      ? { borderColor: accent, backgroundColor: accent + '22' }
      : { borderColor: colors.border },
    canPick ? styles.priceBoxPickable : null,
  ];

  if (canPick && onPress) {
    return (
      <Pressable style={boxStyle} onPress={onPress} accessibilityRole="button">
        {body}
      </Pressable>
    );
  }
  return <View style={boxStyle}>{body}</View>;
}

function pickBestVariant(variants: CatalogVariant[]): CatalogVariant | null {
  if (!variants.length) return null;
  const priced = variants.filter((v) => variantCompareCents(v) != null);
  const onSale = priced.filter((v) => v.onSale);
  const pool = onSale.length ? onSale : priced.length ? priced : variants;
  return [...pool].sort(
    (a, b) => (variantCompareCents(a) ?? 0) - (variantCompareCents(b) ?? 0),
  )[0];
}

function CopyableTitle({ name, onCopied }: { name: string; onCopied: (msg: string) => void }) {
  return (
    <Pressable
      onPress={async () => {
        await Clipboard.setStringAsync(name);
        onCopied(t.proposals.copied(`${name.slice(0, 40)}${name.length > 40 ? '…' : ''}`));
      }}
      onLongPress={async () => {
        await Clipboard.setStringAsync(name);
        onCopied(t.proposals.copied(`${name.slice(0, 40)}${name.length > 40 ? '…' : ''}`));
      }}
    >
      <Text style={styles.cardTitle}>{name}</Text>
      <Text style={styles.copyHint}>{t.proposals.copyHint}</Text>
    </Pressable>
  );
}

type AltPicker = {
  kind: 'sale' | 'often';
  matchKey: string;
  shop: 'silpo' | 'atb';
  shopLabel: string;
  accent: string;
  alternatives: CatalogVariant[];
  selectedName: string | null;
};

function pickCachedImage(
  entry: { silpo: { variants: CatalogVariant[] } | null; atb: { variants: CatalogVariant[] } | null } | undefined,
): string | null {
  if (!entry) return null;
  for (const v of entry.silpo?.variants ?? []) {
    if (v.imageUrl) return v.imageUrl;
  }
  for (const v of entry.atb?.variants ?? []) {
    if (v.imageUrl) return v.imageUrl;
  }
  return null;
}

export function ProposalsScreen() {
  const [matches, setMatches] = useState<SaleMatch[]>([]);
  const [top, setTop] = useState<ItemStat[]>([]);
  const [allItems, setAllItems] = useState<ItemStat[]>([]);
  const [itemImages, setItemImages] = useState<Map<string, string>>(new Map());
  const [oftenPrices, setOftenPrices] = useState<Map<string, OftenBuyPrice>>(new Map());
  /** normName → chosen variant name per shop */
  const [oftenPick, setOftenPick] = useState<
    Map<string, { silpo?: string; atb?: string }>
  >(new Map());
  const [busy, setBusy] = useState(false);
  const [pricingBusy, setPricingBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<'sales' | 'often' | 'mine'>('sales');
  const [picker, setPicker] = useState<AltPicker | null>(null);
  const pricingStarted = useRef(false);

  const matchKey = (m: SaleMatch) => `${m.itemName}-${m.productKey ?? ''}`;

  const resolveOftenVariant = (
    normName: string,
    shop: 'silpo' | 'atb',
    variants: CatalogVariant[],
  ): CatalogVariant | null => {
    const want = oftenPick.get(normName)?.[shop];
    if (want) {
      const found = variants.find(
        (v) => v.name.trim().toLowerCase() === want.trim().toLowerCase(),
      );
      if (found) return found;
    }
    return pickBestVariant(variants);
  };

  const refreshItemLists = useCallback(async () => {
    setTop(await listOftenBuyItems(40));
    const all = await listAllItems();
    setAllItems(all);
    const cache = await loadOftenBuyCache(all.map((i) => i.norm_name));
    const images = new Map<string, string>();
    for (const [norm, entry] of cache) {
      const url = pickCachedImage(entry);
      if (url) images.set(norm, url);
    }
    setItemImages(images);
  }, []);

  const loadLocal = useCallback(async () => {
    try {
      await refreshItemLists();
      const cached = await loadCachedOftenBuyPrices(40);
      if (cached.some((p) => p.silpoVariants.length || p.atbVariants.length)) {
        setOftenPrices(new Map(cached.map((p) => [p.normName, p])));
      }
    } catch {
      // ignore
    }
  }, [refreshItemLists]);

  const loadOftenPrices = useCallback(
    async (force = false, forceRematchNorms?: string[]) => {
      if (pricingBusy || busy) return;
      if (!force && !forceRematchNorms?.length && pricingStarted.current) return;
      pricingStarted.current = true;
      setPricingBusy(true);
      try {
        if (!forceRematchNorms?.length) {
          const cached = await loadCachedOftenBuyPrices(40);
          if (cached.length) {
            setOftenPrices(new Map(cached.map((p) => [p.normName, p])));
          }
        }
        const rows = await fillOftenBuyPrices(40, { forceRematchNorms });
        setOftenPrices(new Map(rows.map((p) => [p.normName, p])));
        const filled = rows.filter((p) => p.silpoVariants.length || p.atbVariants.length).length;
        const silpoHits = rows.reduce((n, p) => n + p.silpoVariants.length, 0);
        const atbHits = rows.reduce((n, p) => n + p.atbVariants.length, 0);
        setMsg(
          `Ціни «часто купую»: ${filled}/${rows.length} товарів · Сільпо ${silpoHits} · АТБ ${atbHits} варіантів`,
        );
      } catch (e) {
        setMsg(e instanceof Error ? e.message : String(e));
        pricingStarted.current = false;
      } finally {
        setPricingBusy(false);
      }
    },
    [busy, pricingBusy],
  );

  const onToggleStar = useCallback(
    async (normName: string) => {
      await toggleItemStar(normName);
      await refreshItemLists();
    },
    [refreshItemLists],
  );

  const onToggleBookmark = useCallback(
    async (normName: string) => {
      await toggleItemBookmark(normName);
      await refreshItemLists();
    },
    [refreshItemLists],
  );

  const onRemoveFromOften = useCallback(
    async (normName: string) => {
      await removeFromOftenBuy(normName);
      await refreshItemLists();
    },
    [refreshItemLists],
  );

  const scanOffers = useCallback(async () => {
    setBusy(true);
    setMsg(null);
    setPicker(null);
    setOftenPick(new Map());
    pricingStarted.current = true;
    try {
      const result = await buildSaleMatches();
      setMatches(result.matches);
      setOftenPrices(new Map(result.oftenBuyPrices.map((p) => [p.normName, p])));
      await refreshItemLists();
      setMsg(result.note);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
      pricingStarted.current = false;
    } finally {
      setBusy(false);
    }
  }, [refreshItemLists]);

  const openSaleAlternatives = useCallback((m: SaleMatch, shop: 'silpo' | 'atb') => {
    const alternatives = shop === 'silpo' ? m.silpoAlternatives : m.atbAlternatives;
    if (alternatives.length < 2) return;
    setPicker({
      kind: 'sale',
      matchKey: matchKey(m),
      shop,
      shopLabel: shop === 'silpo' ? 'Сільпо' : 'АТБ',
      accent: shop === 'silpo' ? colors.silpo : colors.atb,
      alternatives,
      selectedName: shop === 'silpo' ? m.silpoOffer : m.atbOffer,
    });
  }, []);

  const openOftenAlternatives = useCallback(
    (normName: string, shop: 'silpo' | 'atb', variants: CatalogVariant[], selected: string | null) => {
      if (variants.length < 2) return;
      setPicker({
        kind: 'often',
        matchKey: normName,
        shop,
        shopLabel: shop === 'silpo' ? 'Сільпо' : 'АТБ',
        accent: shop === 'silpo' ? colors.silpo : colors.atb,
        alternatives: variants,
        selectedName: selected,
      });
    },
    [],
  );

  const pickAlternative = useCallback(
    (v: CatalogVariant) => {
      if (!picker) return;
      if (picker.kind === 'sale') {
        setMatches((prev) =>
          prev.map((m) =>
            matchKey(m) === picker.matchKey ? applyVariantOverride(m, picker.shop, v) : m,
          ),
        );
      } else {
        setOftenPick((prev) => {
          const next = new Map(prev);
          const cur = { ...(next.get(picker.matchKey) ?? {}) };
          if (picker.shop === 'silpo') cur.silpo = v.name;
          else cur.atb = v.name;
          next.set(picker.matchKey, cur);
          return next;
        });
      }
      setPicker(null);
    },
    [picker],
  );

  useFocusEffect(
    useCallback(() => {
      void loadLocal();
    }, [loadLocal]),
  );

  const onCopied = useCallback((text: string) => {
    setMsg(text);
  }, []);

  const selectTab = (next: 'sales' | 'often' | 'mine') => {
    setTab(next);
    if (next === 'often' && !busy && !pricingBusy) {
      void loadOftenPrices(true);
    }
    if (next === 'mine') {
      void refreshItemLists();
    }
  };

  return (
    <>
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={busy} onRefresh={scanOffers} tintColor={colors.text} />
      }
    >
      <Text style={styles.title}>{t.proposals.title}</Text>
      <Text style={styles.sub}>{t.proposals.subtitle}</Text>

      <View style={styles.tabs}>
        <Pressable
          style={[styles.tab, tab === 'sales' && styles.tabOn]}
          onPress={() => selectTab('sales')}
        >
          <Text style={[styles.tabText, tab === 'sales' && styles.tabTextOn]} numberOfLines={1}>
            {t.proposals.tabSales(matches.length)}
          </Text>
        </Pressable>
        <Pressable
          style={[styles.tab, tab === 'often' && styles.tabOn]}
          onPress={() => selectTab('often')}
        >
          <Text style={[styles.tabText, tab === 'often' && styles.tabTextOn]} numberOfLines={1}>
            {t.proposals.tabOften(top.length)}
          </Text>
        </Pressable>
        <Pressable
          style={[styles.tab, tab === 'mine' && styles.tabOn]}
          onPress={() => selectTab('mine')}
        >
          <Text style={[styles.tabText, tab === 'mine' && styles.tabTextOn]} numberOfLines={1}>
            {t.proposals.tabMine(allItems.length)}
          </Text>
        </Pressable>
      </View>

      {tab !== 'mine' ? (
        <Pressable style={styles.reload} onPress={scanOffers} disabled={busy}>
          {busy ? (
            <ActivityIndicator color="#111" />
          ) : (
            <Text style={styles.reloadText}>{t.proposals.reload}</Text>
          )}
        </Pressable>
      ) : (
        <Text style={styles.mineHint}>{t.proposals.mineHint}</Text>
      )}
      {msg ? <Text style={styles.msg}>{msg}</Text> : null}
      {pricingBusy && tab !== 'mine' ? (
        <View style={styles.pricingRow}>
          <ActivityIndicator color={colors.ok} />
          <Text style={styles.hint}>{t.proposals.pricing}</Text>
        </View>
      ) : null}

      {tab === 'sales' ? (
        matches.length === 0 ? (
          <Text style={styles.empty}>{t.proposals.emptySales}</Text>
        ) : (
          matches.map((m) => {
            const save = saveLine(m);
            const silpoCanPick = m.silpoAlternatives.length >= 2;
            const atbCanPick = m.atbAlternatives.length >= 2;
            return (
              <View key={matchKey(m)} style={styles.card}>
                <CopyableTitle name={m.itemName} onCopied={onCopied} />
                <Text style={styles.meta}>
                  Часто купуєте · востаннє {money(m.lastPriceCents)}
                  {m.receiptCount > 0 ? ` · ${m.receiptCount} чеків` : ''}
                </Text>
                {(silpoCanPick || atbCanPick) && (
                  <Text style={styles.variantsHint}>{t.proposals.variantsHint}</Text>
                )}
                <View style={styles.priceRow}>
                  <ShopPriceBox
                    shop="СІЛЬПО"
                    onSale={m.silpoOnSale}
                    priceCents={m.silpoPriceCents}
                    oldPriceCents={m.silpoOldPriceCents}
                    accent={colors.silpo}
                    unavailableReason={shopUnavailableReason(
                      m.itemName,
                      'silpo',
                      m.silpoPriceCents != null,
                    )}
                    imageUrl={m.silpoImageUrl}
                    unitLabel={m.silpoUnitLabel}
                    substitute={m.silpoSubstitute}
                    productName={m.silpoOffer}
                    canPick={silpoCanPick}
                    onPress={() => openSaleAlternatives(m, 'silpo')}
                  />
                  <ShopPriceBox
                    shop="АТБ"
                    onSale={m.atbOnSale}
                    priceCents={m.atbPriceCents}
                    oldPriceCents={m.atbOldPriceCents}
                    accent={colors.atb}
                    unavailableReason={shopUnavailableReason(
                      m.itemName,
                      'atb',
                      m.atbPriceCents != null,
                    )}
                    imageUrl={m.atbImageUrl}
                    unitLabel={m.atbUnitLabel}
                    substitute={m.atbSubstitute}
                    productName={m.atbOffer}
                    canPick={atbCanPick}
                    onPress={() => openSaleAlternatives(m, 'atb')}
                  />
                </View>
                {save ? <Text style={styles.save}>{save}</Text> : null}
              </View>
            );
          })
        )
      ) : tab === 'often' ? (
        top.length === 0 ? (
          <Text style={styles.empty}>{t.proposals.emptyOften}</Text>
        ) : (
        top.map((it) => {
          const p = oftenPrices.get(it.norm_name);
          const silpoVars = p?.silpoVariants ?? [];
          const atbVars = p?.atbVariants ?? [];
          const silpoV = resolveOftenVariant(it.norm_name, 'silpo', silpoVars);
          const atbV = resolveOftenVariant(it.norm_name, 'atb', atbVars);
          const silpoPrice = silpoV ? variantCompareCents(silpoV) : null;
          const atbPrice = atbV ? variantCompareCents(atbV) : null;
          const silpoOld = silpoV ? variantCompareOld(silpoV) : null;
          const atbOld = atbV ? variantCompareOld(atbV) : null;
          const silpoCanPick = silpoVars.length >= 2;
          const atbCanPick = atbVars.length >= 2;
          const bothMiss = !silpoVars.length && !atbVars.length && !pricingBusy;
          const bookmarked = Boolean(it.bookmarked_at);
          const starred = Boolean(it.starred_at);
          return (
            <View key={it.id} style={styles.card}>
              <View style={styles.oftenHeader}>
                <View style={styles.oftenTitleWrap}>
                  <CopyableTitle name={it.display_name} onCopied={onCopied} />
                  <Text style={styles.meta}>
                    {bookmarked ? `${t.proposals.bookmarked} · ` : ''}
                    {starred ? `${t.proposals.starred} · ` : ''}
                    {it.receipt_count} чеків · востаннє {money(it.last_price_cents)}
                  </Text>
                </View>
                <View style={styles.oftenActions}>
                  <Pressable
                    onPress={() => void onToggleBookmark(it.norm_name)}
                    hitSlop={8}
                    style={[styles.iconBtn, bookmarked && styles.bookmarkBtnOn]}
                    accessibilityLabel={
                      bookmarked ? t.proposals.unbookmark : t.proposals.bookmark
                    }
                  >
                    <Ionicons
                      name={bookmarked ? 'bookmark' : 'bookmark-outline'}
                      size={18}
                      color={bookmarked ? colors.ok : colors.muted}
                    />
                  </Pressable>
                  <Pressable
                    onPress={() => void onRemoveFromOften(it.norm_name)}
                    hitSlop={8}
                    style={styles.iconBtn}
                    accessibilityLabel={t.proposals.removeFromOften}
                  >
                    <Ionicons name="remove-circle-outline" size={20} color={colors.muted} />
                  </Pressable>
                </View>
              </View>
              {(silpoCanPick || atbCanPick) && (
                <Text style={styles.variantsHint}>{t.proposals.variantsHint}</Text>
              )}
              <View style={styles.priceRow}>
                <ShopPriceBox
                  shop="СІЛЬПО"
                  onSale={Boolean(silpoV?.onSale)}
                  priceCents={silpoPrice}
                  oldPriceCents={silpoOld}
                  accent={colors.silpo}
                  unavailableReason={
                    shopUnavailableReason(it.display_name, 'silpo', silpoPrice != null) ??
                    (pricingBusy ? 'шукаю…' : null)
                  }
                  imageUrl={silpoV?.imageUrl}
                  unitLabel={
                    silpoV?.byWeight && silpoV.pricePerKgCents != null
                      ? '₴/кг'
                      : (silpoV?.unitLabel ?? null)
                  }
                  productName={silpoV?.name ?? null}
                  canPick={silpoCanPick}
                  onPress={() =>
                    openOftenAlternatives(
                      it.norm_name,
                      'silpo',
                      silpoVars,
                      silpoV?.name ?? null,
                    )
                  }
                />
                <ShopPriceBox
                  shop="АТБ"
                  onSale={Boolean(atbV?.onSale)}
                  priceCents={atbPrice}
                  oldPriceCents={atbOld}
                  accent={colors.atb}
                  unavailableReason={
                    shopUnavailableReason(it.display_name, 'atb', atbPrice != null) ??
                    (pricingBusy ? 'шукаю…' : null)
                  }
                  imageUrl={atbV?.imageUrl}
                  unitLabel={
                    atbV?.byWeight && atbV.pricePerKgCents != null
                      ? '₴/кг'
                      : (atbV?.unitLabel ?? null)
                  }
                  productName={atbV?.name ?? null}
                  canPick={atbCanPick}
                  onPress={() =>
                    openOftenAlternatives(it.norm_name, 'atb', atbVars, atbV?.name ?? null)
                  }
                />
              </View>
              {bothMiss ? (
                <Pressable
                  style={styles.rematchBtn}
                  onPress={() => void loadOftenPrices(true, [it.norm_name])}
                >
                  <Text style={styles.rematchText}>{t.proposals.rematch}</Text>
                </Pressable>
              ) : null}
            </View>
          );
        })
        )
      ) : allItems.length === 0 ? (
        <Text style={styles.empty}>{t.proposals.emptyMine}</Text>
      ) : (
        allItems.map((it) => {
          const starred = Boolean(it.starred_at);
          const img =
            itemImages.get(it.norm_name) ??
            oftenPrices.get(it.norm_name)?.silpoVariants.find((v) => v.imageUrl)?.imageUrl ??
            oftenPrices.get(it.norm_name)?.atbVariants.find((v) => v.imageUrl)?.imageUrl ??
            null;
          return (
            <View key={it.id} style={styles.mineRow}>
              {img ? (
                <Image source={{ uri: img }} style={styles.mineImg} resizeMode="contain" />
              ) : (
                <View style={[styles.mineImg, styles.mineImgEmpty]}>
                  <Text style={styles.mineImgLetter}>
                    {it.display_name.trim().charAt(0).toUpperCase() || '?'}
                  </Text>
                </View>
              )}
              <View style={styles.mineBody}>
                <CopyableTitle name={it.display_name} onCopied={onCopied} />
                <Text style={styles.meta}>
                  {starred ? `${t.proposals.starred} · ` : ''}
                  {it.receipt_count} чеків
                  {it.buy_count > 0 ? ` · ×${Math.round(it.buy_count * 10) / 10}` : ''}
                  {it.last_price_cents != null ? ` · востаннє ${money(it.last_price_cents)}` : ''}
                </Text>
              </View>
              <Pressable
                onPress={() => void onToggleStar(it.norm_name)}
                hitSlop={8}
                style={[styles.iconBtn, starred && styles.starBtnOn]}
                accessibilityLabel={starred ? t.proposals.unstar : t.proposals.star}
              >
                <Ionicons
                  name={starred ? 'star' : 'star-outline'}
                  size={22}
                  color={starred ? colors.warn : colors.muted}
                />
              </Pressable>
            </View>
          );
        })
      )}
    </ScrollView>

      <Modal
        visible={picker != null}
        animationType="slide"
        transparent
        onRequestClose={() => setPicker(null)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setPicker(null)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>
              {picker ? t.proposals.alternativesTitle(picker.shopLabel) : ''}
            </Text>
            <ScrollView style={styles.sheetList} contentContainerStyle={styles.sheetListContent}>
              {(picker?.alternatives ?? []).map((v) => {
                const selected =
                  picker?.selectedName != null &&
                  v.name.trim().toLowerCase() === picker.selectedName.trim().toLowerCase();
                const compare = variantCompareCents(v);
                return (
                  <Pressable
                    key={`${v.store}-${v.name}`}
                    style={[
                      styles.sheetRow,
                      selected ? { borderColor: picker!.accent, backgroundColor: picker!.accent + '22' } : null,
                    ]}
                    onPress={() => pickAlternative(v)}
                  >
                    {v.imageUrl ? (
                      <Image source={{ uri: v.imageUrl }} style={styles.sheetImg} resizeMode="contain" />
                    ) : (
                      <View style={[styles.sheetImg, styles.saleImgEmpty]}>
                        <Text style={styles.saleImgLetter}>
                          {(v.brand ?? v.name).trim().charAt(0).toUpperCase() || '?'}
                        </Text>
                      </View>
                    )}
                    <View style={styles.sheetBody}>
                      <Text style={styles.variantName} numberOfLines={2}>
                        {v.name}
                      </Text>
                      <Text style={styles.variantMeta}>
                        {v.brand ? `${v.brand} · ` : ''}
                        {v.onSale ? 'акція · ' : ''}
                        {v.byWeight && v.pricePerKgCents != null ? '₴/кг' : v.unitLabel}
                      </Text>
                      <Text style={styles.variantPrice}>
                        {money(compare)}
                        {v.byWeight && compare != null ? ' / кг' : ''}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Pressable style={styles.sheetClose} onPress={() => setPicker(null)}>
              <Text style={styles.sheetCloseText}>{t.proposals.closeSheet}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl, paddingBottom: 48 },
  title: { ...textStyles.title, marginBottom: 6 },
  sub: { color: colors.muted, marginBottom: spacing.md, lineHeight: 20 },
  tabs: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  tab: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  tabOn: { borderColor: colors.ok, backgroundColor: colors.ok + '22' },
  tabText: { color: colors.muted, fontWeight: '700', fontSize: 11, textAlign: 'center' },
  tabTextOn: { color: colors.ok },
  reload: {
    backgroundColor: colors.ok,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
    marginBottom: 10,
  },
  reloadText: { color: '#111', fontWeight: '800' },
  msg: { color: colors.warn, marginBottom: 14, fontSize: 12, lineHeight: 18 },
  hint: { color: colors.muted, marginBottom: 0, fontSize: 13, lineHeight: 18, flex: 1 },
  pricingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: spacing.md },
  empty: { color: colors.muted, lineHeight: 20, marginTop: spacing.sm },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 10,
  },
  cardTitle: { color: colors.text, fontWeight: '700', marginBottom: 2 },
  copyHint: { color: colors.muted, fontSize: 11, marginBottom: 4 },
  meta: { color: colors.muted, fontSize: 12, lineHeight: 18, marginBottom: 2 },
  oftenHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  oftenTitleWrap: { flex: 1, minWidth: 0 },
  oftenActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
  },
  starBtnOn: { borderColor: colors.warn, backgroundColor: colors.warn + '22' },
  bookmarkBtnOn: { borderColor: colors.ok, backgroundColor: colors.ok + '22' },
  mineHint: { color: colors.muted, fontSize: 12, lineHeight: 18, marginBottom: 12 },
  mineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    marginBottom: 8,
  },
  mineImg: {
    width: 52,
    height: 52,
    borderRadius: 8,
    backgroundColor: colors.bg,
  },
  mineImgEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  mineImgLetter: { color: colors.muted, fontWeight: '800', fontSize: 18 },
  mineBody: { flex: 1, minWidth: 0 },
  rematchBtn: {
    marginTop: 10,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rematchText: { color: colors.ok, fontWeight: '700', fontSize: 12 },
  priceRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  priceBox: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    backgroundColor: colors.bg,
  },
  saleImg: {
    width: '100%',
    height: 72,
    borderRadius: 8,
    marginBottom: 8,
    backgroundColor: colors.surface,
  },
  saleImgEmpty: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  saleImgLetter: { color: colors.muted, fontWeight: '800', fontSize: 20 },
  shop: { fontWeight: '800', fontSize: 12, marginBottom: 4 },
  price: { color: colors.text, fontWeight: '800', fontSize: 14, marginBottom: 4 },
  was: {
    color: colors.muted,
    fontSize: 11,
    textDecorationLine: 'line-through',
  },
  offerMuted: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  save: { color: colors.ok, fontWeight: '700', fontSize: 12, marginTop: 10 },
  variantsHint: { color: colors.muted, fontSize: 11, marginTop: 8, marginBottom: 0 },
  slotName: { color: colors.muted, fontSize: 11, lineHeight: 15, marginBottom: 4 },
  priceBoxPickable: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  pickChip: {
    marginTop: 8,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  pickChipText: { fontSize: 11, fontWeight: '800' },
  variantName: { color: colors.text, fontWeight: '600', fontSize: 13, lineHeight: 18 },
  variantMeta: { color: colors.muted, fontSize: 11, marginTop: 2 },
  variantPrice: { color: colors.text, fontWeight: '800', fontSize: 14, marginTop: 4 },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sheet: {
    maxHeight: '72%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginTop: 10,
    marginBottom: 12,
  },
  sheetTitle: {
    ...textStyles.title,
    fontSize: 16,
    marginBottom: spacing.sm,
  },
  sheetList: { flexGrow: 0 },
  sheetListContent: { paddingBottom: spacing.sm },
  sheetRow: {
    flexDirection: 'row',
    gap: 10,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
    backgroundColor: colors.bg,
  },
  sheetImg: {
    width: 56,
    height: 56,
    borderRadius: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sheetBody: { flex: 1 },
  sheetClose: {
    marginTop: spacing.sm,
    paddingVertical: 12,
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sheetCloseText: { color: colors.text, fontWeight: '700' },
});
