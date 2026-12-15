import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import { isJunkItemName, listTopItems, type ItemStat } from '../db/frequency';
import { t } from '../i18n/uk';
import {
  buildSaleMatches,
  fillOftenBuyPrices,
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

function shopUnavailableReason(itemName: string, shop: 'silpo' | 'atb'): string | null {
  const exclusive = exclusiveStoreForName(itemName);
  if (exclusive === 'silpo' && shop === 'atb') return 'Лише бренд Сільпо';
  if (exclusive === 'atb' && shop === 'silpo') return 'Лише бренд АТБ';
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
}: {
  shop: string;
  onSale: boolean;
  priceCents: number | null;
  oldPriceCents: number | null;
  accent: string;
  unavailableReason?: string | null;
  imageUrl?: string | null;
  unitLabel?: string | null;
}) {
  const hasLive = priceCents != null;
  return (
    <View
      style={[
        styles.priceBox,
        onSale && hasLive
          ? { borderColor: accent, backgroundColor: accent + '22' }
          : { borderColor: colors.border },
      ]}
    >
      {imageUrl ? (
        <Image source={{ uri: imageUrl }} style={styles.saleImg} resizeMode="contain" />
      ) : (
        <View style={[styles.saleImg, styles.saleImgEmpty]}>
          <Text style={styles.saleImgLetter}>{shop.charAt(0)}</Text>
        </View>
      )}
      <Text style={[styles.shop, { color: accent }]}>
        {shop} · {onSale && hasLive ? 'АКЦІЯ' : 'зараз'}
      </Text>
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
              : unitLabel ?? 'каталог'
            : unavailableReason
              ? unavailableReason
              : 'немає збігу'}
        </Text>
      )}
    </View>
  );
}

function VariantRow({ v }: { v: CatalogVariant }) {
  const compareCents = v.byWeight && v.pricePerKgCents != null ? v.pricePerKgCents : v.priceCents;
  const compareOld =
    v.byWeight && v.oldPricePerKgCents != null ? v.oldPricePerKgCents : v.oldPriceCents;
  const unitMain = v.byWeight && v.pricePerKgCents != null ? '₴/кг' : v.unitLabel;
  const from100g = v.pricedPer100g;
  const shelf100 =
    v.byWeight && v.shelfPer100gCents != null && (!from100g || v.unitLabel !== '₴/кг')
      ? v.shelfPer100gCents
      : null;

  return (
    <View style={styles.variantRow}>
      {v.imageUrl ? (
        <Image source={{ uri: v.imageUrl }} style={styles.variantImg} resizeMode="contain" />
      ) : (
        <View style={[styles.variantImg, styles.variantImgEmpty]}>
          <Text style={styles.variantImgLetter}>
            {(v.brand ?? v.name).trim().charAt(0).toUpperCase() || '?'}
          </Text>
        </View>
      )}
      <View style={styles.variantBody}>
        <Text style={styles.variantName} numberOfLines={2}>
          {v.name}
        </Text>
        <Text style={styles.variantMeta}>
          {v.brand ? `${v.brand} · ` : ''}
          {v.byWeight ? 'вагове · ' : ''}
          {unitMain}
          {from100g ? ' · з ₴/100 г ×10' : ''}
          {v.onSale ? ' · акція' : ''}
        </Text>
        <Text style={styles.variantPrice}>
          {money(compareCents)}
          {v.byWeight && compareCents != null ? ' / кг' : ''}
          {compareOld != null && compareCents != null && compareOld > compareCents
            ? `  (було ${money(compareOld)}${v.byWeight ? '/кг' : ''})`
            : ''}
        </Text>
        {from100g && v.priceCents != null ? (
          <Text style={styles.variantNorm}>у каталозі {money(v.priceCents)} / 100 г</Text>
        ) : null}
        {!from100g && shelf100 != null && v.pricePerKgCents != null ? (
          <Text style={styles.variantNorm}>на вітрині ≈ {money(shelf100)} / 100 г</Text>
        ) : null}
      </View>
    </View>
  );
}

function VariantShopBlock({
  title,
  accent,
  variants,
  emptyHint,
}: {
  title: string;
  accent: string;
  variants: CatalogVariant[];
  emptyHint: string;
}) {
  return (
    <View style={styles.variantBlock}>
      <Text style={[styles.variantShopTitle, { color: accent }]}>
        {title}
        {variants.length ? ` · ${variants.length}` : ''}
      </Text>
      {variants.length === 0 ? (
        <Text style={styles.offerMuted}>{emptyHint}</Text>
      ) : (
        variants.map((v) => <VariantRow key={`${v.store}-${v.name}`} v={v} />)
      )}
    </View>
  );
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

export function ProposalsScreen() {
  const [matches, setMatches] = useState<SaleMatch[]>([]);
  const [top, setTop] = useState<ItemStat[]>([]);
  const [oftenPrices, setOftenPrices] = useState<Map<string, OftenBuyPrice>>(new Map());
  const [busy, setBusy] = useState(false);
  const [pricingBusy, setPricingBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<'sales' | 'often'>('sales');
  const pricingStarted = useRef(false);

  const loadLocal = useCallback(async () => {
    try {
      const rows = (await listTopItems(50)).filter((r) => !isJunkItemName(r.display_name));
      setTop(rows.slice(0, 40));
    } catch {
      // ignore
    }
  }, []);

  const loadOftenPrices = useCallback(
    async (force = false) => {
      if (pricingBusy || busy) return;
      if (!force && pricingStarted.current) return;
      pricingStarted.current = true;
      setPricingBusy(true);
      try {
        const rows = await fillOftenBuyPrices(40);
        setOftenPrices(new Map(rows.map((p) => [p.normName, p])));
        const filled = rows.filter((p) => p.silpoVariants.length || p.atbVariants.length).length;
        const silpoHits = rows.reduce((n, p) => n + p.silpoVariants.length, 0);
        const atbHits = rows.reduce((n, p) => n + p.atbVariants.length, 0);
        setMsg(
          `Ціни «часто купую»: ${filled}/${rows.length} товарів · Сільпо ${silpoHits} · АТБ ${atbHits} варіантів (обидва каталоги без логіну)`,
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

  const scanOffers = useCallback(async () => {
    setBusy(true);
    setMsg(null);
    pricingStarted.current = true;
    try {
      const result = await buildSaleMatches();
      setMatches(result.matches);
      setTop((await listTopItems(50)).filter((r) => !isJunkItemName(r.display_name)).slice(0, 40));
      setOftenPrices(new Map(result.oftenBuyPrices.map((p) => [p.normName, p])));
      setMsg(result.note);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
      pricingStarted.current = false;
    } finally {
      setBusy(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadLocal();
    }, [loadLocal]),
  );

  const onCopied = useCallback((text: string) => {
    setMsg(text);
  }, []);

  const selectTab = (next: 'sales' | 'often') => {
    setTab(next);
    if (next === 'often' && !busy && !pricingBusy) {
      const hasLive = Array.from(oftenPrices.values()).some(
        (p) => p.silpoVariants.length > 0 || p.atbVariants.length > 0,
      );
      if (!hasLive) void loadOftenPrices(true);
    }
  };

  return (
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
          <Text style={[styles.tabText, tab === 'sales' && styles.tabTextOn]}>
            {t.proposals.tabSales(matches.length)}
          </Text>
        </Pressable>
        <Pressable
          style={[styles.tab, tab === 'often' && styles.tabOn]}
          onPress={() => selectTab('often')}
        >
          <Text style={[styles.tabText, tab === 'often' && styles.tabTextOn]}>
            {t.proposals.tabOften(top.length)}
          </Text>
        </Pressable>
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

      {tab === 'sales' ? (
        matches.length === 0 ? (
          <Text style={styles.empty}>{t.proposals.emptySales}</Text>
        ) : (
          matches.map((m) => {
            const save = saveLine(m);
            return (
              <View key={`${m.itemName}-${m.productKey ?? ''}`} style={styles.card}>
                <CopyableTitle name={m.itemName} onCopied={onCopied} />
                <Text style={styles.meta}>
                  Часто купуєте · востаннє {money(m.lastPriceCents)}
                  {m.receiptCount > 0 ? ` · ${m.receiptCount} чеків` : ''}
                </Text>
                <View style={styles.priceRow}>
                  <ShopPriceBox
                    shop="СІЛЬПО"
                    onSale={m.silpoOnSale}
                    priceCents={m.silpoPriceCents}
                    oldPriceCents={m.silpoOldPriceCents}
                    accent={colors.silpo}
                    unavailableReason={shopUnavailableReason(m.itemName, 'silpo')}
                    imageUrl={m.silpoImageUrl}
                    unitLabel={m.silpoUnitLabel}
                  />
                  <ShopPriceBox
                    shop="АТБ"
                    onSale={m.atbOnSale}
                    priceCents={m.atbPriceCents}
                    oldPriceCents={m.atbOldPriceCents}
                    accent={colors.atb}
                    unavailableReason={shopUnavailableReason(m.itemName, 'atb')}
                    imageUrl={m.atbImageUrl}
                    unitLabel={m.atbUnitLabel}
                  />
                </View>
                {save ? <Text style={styles.save}>{save}</Text> : null}
              </View>
            );
          })
        )
      ) : top.length === 0 ? (
        <Text style={styles.empty}>{t.proposals.emptyOften}</Text>
      ) : (
        top.map((it) => {
          const p = oftenPrices.get(it.norm_name);
          const silpoVars = p?.silpoVariants ?? [];
          const atbVars = p?.atbVariants ?? [];
          return (
            <View key={it.id} style={styles.card}>
              <CopyableTitle name={it.display_name} onCopied={onCopied} />
              <Text style={styles.meta}>
                {it.receipt_count} чеків · к-сть≈{it.buy_count} · востаннє {money(it.last_price_cents)}
              </Text>
              <VariantShopBlock
                title="СІЛЬПО"
                accent={colors.silpo}
                variants={silpoVars}
                emptyHint={
                  shopUnavailableReason(it.display_name, 'silpo') ??
                  (pricingBusy ? 'шукаю…' : 'немає варіантів у каталозі')
                }
              />
              <VariantShopBlock
                title="АТБ"
                accent={colors.atb}
                variants={atbVars}
                emptyHint={
                  shopUnavailableReason(it.display_name, 'atb') ??
                  (pricingBusy ? 'шукаю…' : 'немає варіантів у каталозі')
                }
              />
            </View>
          );
        })
      )}
    </ScrollView>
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
  tabText: { color: colors.muted, fontWeight: '700', fontSize: 12, textAlign: 'center' },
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
  variantBlock: { marginTop: 12 },
  variantShopTitle: { fontWeight: '800', fontSize: 12, marginBottom: 8 },
  variantRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  variantImg: {
    width: 64,
    height: 64,
    borderRadius: 10,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  variantImgEmpty: { alignItems: 'center', justifyContent: 'center' },
  variantImgLetter: { color: colors.muted, fontWeight: '800', fontSize: 22 },
  variantBody: { flex: 1 },
  variantName: { color: colors.text, fontWeight: '600', fontSize: 13, lineHeight: 18 },
  variantMeta: { color: colors.muted, fontSize: 11, marginTop: 2 },
  variantPrice: { color: colors.text, fontWeight: '800', fontSize: 14, marginTop: 4 },
  variantNorm: { color: colors.ok, fontSize: 11, marginTop: 2, fontWeight: '600' },
});
