/** Рядки картки «Часто купую»: заголовок, назва мережі, варіант, низ картки. */
import { memo } from 'react';
import { Image, Text, View } from 'react-native';
import { tn } from '../../i18n/notify';
import type { CatalogVariant, StoreId } from '../../sync/saleMatches/types';
import { colors } from '../../theme';
import { formatMoneyUah } from '../../util/units';
import { CopyableTitle } from './CopyableTitle';
import { isMaybeMatch, type OftenItem, type Verdict, type VerdictRequest } from './logic';
import { MatchActions } from './MatchActions';
import { shopUnavailableReason } from './shopReason';
import { styles } from './styles';

export const OftenHead = memo(function OftenHead({
  item,
  onCopied,
}: {
  item: OftenItem;
  onCopied: (msg: string) => void;
}) {
  return (
    <View style={[styles.segment, styles.segmentHead]}>
      <CopyableTitle name={item.display_name} onCopied={onCopied} />
      <Text style={styles.meta}>
        {item.receipt_count} чеків · к-сть≈{item.buy_count} · востаннє{' '}
        {formatMoneyUah(item.last_price_cents)}
      </Text>
    </View>
  );
});

export const OftenShopTitle = memo(function OftenShopTitle({
  store,
  count,
  itemName,
  pricingBusy,
}: {
  store: StoreId;
  count: number;
  itemName: string;
  pricingBusy: boolean;
}) {
  return (
    <View style={[styles.segment, styles.shopTitleRow]}>
      <Text
        style={[styles.variantShopTitle, { color: store === 'silpo' ? colors.silpo : colors.atb }]}
      >
        {store === 'silpo' ? 'СІЛЬПО' : 'АТБ'}
        {count ? ` · ${count}` : ''}
      </Text>
      {count === 0 ? (
        <Text style={styles.offerMuted}>
          {shopUnavailableReason(itemName, store) ??
            (pricingBusy ? 'шукаю…' : 'немає варіантів у каталозі')}
        </Text>
      ) : null}
    </View>
  );
});

export const OftenVariant = memo(function OftenVariant({
  itemNorm,
  variant: v,
  verdict,
  onVerdict,
}: {
  itemNorm: string;
  variant: CatalogVariant;
  verdict: Verdict;
  onVerdict: (request: VerdictRequest) => void;
}) {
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
    <View style={styles.segment}>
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
            {formatMoneyUah(compareCents)}
            {v.byWeight && compareCents != null ? ' / кг' : ''}
            {compareOld != null && compareCents != null && compareOld > compareCents
              ? `  (було ${formatMoneyUah(compareOld)}${v.byWeight ? '/кг' : ''})`
              : ''}
          </Text>
          {from100g && v.priceCents != null ? (
            <Text style={styles.variantNorm}>у каталозі {formatMoneyUah(v.priceCents)} / 100 г</Text>
          ) : null}
          {!from100g && shelf100 != null && v.pricePerKgCents != null ? (
            <Text style={styles.variantNorm}>на вітрині ≈ {formatMoneyUah(shelf100)} / 100 г</Text>
          ) : null}
          {isMaybeMatch(v.confidence, verdict) ? (
            <Text style={styles.maybe}>{tn.match.maybe}</Text>
          ) : null}
          {v.externalKey ? (
            <MatchActions
              itemNorm={itemNorm}
              store={v.store}
              externalKey={v.externalKey}
              verdict={verdict}
              onVerdict={onVerdict}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
});

export function OftenFoot() {
  return <View style={[styles.segment, styles.segmentFoot]} />;
}
