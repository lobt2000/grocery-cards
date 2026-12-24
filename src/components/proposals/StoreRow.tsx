/** Рядок одного магазину на картці: ціна, знижка, теги, дати, дії зі збігом. */
import { memo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { tn } from '../../i18n/notify';
import { t } from '../../i18n/uk';
import type { StoreId } from '../../sync/saleMatches/types';
import { formatMoneyUah } from '../../util/units';
import { discountPercent } from './display';
import { ItemThumb } from './ItemThumb';
import { isMaybeMatch, type Slot, type VerdictRequest } from './logic';
import { MatchActions } from './MatchActions';
import { PromoChips } from './PromoChips';
import { SHOPS } from './shops';
import { shopUnavailableReason } from './shopReason';
import { styles } from './styles';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const StoreRow = memo(function StoreRow({
  store,
  itemName,
  itemNorm,
  slot,
  canPick,
  searching = false,
  best,
  today,
  onVerdict,
  onPick,
}: {
  store: StoreId;
  itemName: string;
  itemNorm: string | undefined;
  slot: Omit<Slot, 'alternatives'>;
  canPick: boolean;
  searching?: boolean;
  /** Найдешевший серед магазинів з ціною. */
  best: boolean;
  today: string;
  onVerdict: (request: VerdictRequest) => void;
  onPick: () => void;
}) {
  const { label, accent } = SHOPS[store];
  const { priceCents, oldPriceCents, unitLabel, substitute, offerName, externalKey, verdict } = slot;

  if (priceCents == null) {
    const reason =
      shopUnavailableReason(itemName, store) ??
      (searching ? t.proposals.searching : t.proposals.noMatch);
    return (
      <Pressable
        style={styles.storeMissingRow}
        onPress={onPick}
        disabled={!canPick}
        accessibilityRole={canPick ? 'button' : undefined}
      >
        <Text style={styles.storeMissing} numberOfLines={2}>
          <Text style={[styles.storeLabelInline, { color: accent }]}>{label}</Text>
          {` · ${reason}`}
        </Text>
        {canPick ? (
          <Text style={[styles.pick, { color: accent }]}>{t.proposals.tapToChoose}</Text>
        ) : null}
      </Pressable>
    );
  }

  const onSale = slot.onSale;
  const perKg = unitLabel === '₴/кг';
  const old = onSale && oldPriceCents != null && oldPriceCents > priceCents ? oldPriceCents : null;
  const pct = onSale ? discountPercent(priceCents, old) : null;
  const actionable = Boolean(itemNorm && externalKey);
  const showName = offerName != null && !same(offerName, itemName);

  return (
    <View style={[styles.storeRow, onSale && { borderLeftColor: accent }]}>
      <Pressable
        style={styles.storeLine}
        onPress={onPick}
        disabled={!canPick}
        accessibilityRole={canPick ? 'button' : undefined}
      >
        <Text style={[styles.storeLabel, { color: accent }]}>{label}</Text>
        <ItemThumb uri={slot.imageUrl} name={offerName ?? itemName} size={32} />
        <View style={styles.storePrices}>
          <Text style={styles.storePrice}>
            {formatMoneyUah(priceCents)}
            {perKg ? ' / кг' : ''}
          </Text>
          {old != null ? (
            <Text style={styles.was}>
              {formatMoneyUah(old)}
              {perKg ? '/кг' : ''}
            </Text>
          ) : null}
          {pct != null ? (
            <Text style={[styles.pct, { color: accent, borderColor: accent }]}>−{pct}%</Text>
          ) : null}
          {best ? <Text style={styles.best}>{t.proposals.cheapest}</Text> : null}
        </View>
        {canPick ? (
          <Text style={[styles.pick, { color: accent }]}>{t.proposals.tapToChoose}</Text>
        ) : null}
      </Pressable>
      <View style={styles.storeDetails}>
        {showName ? (
          <Text style={styles.offerName} numberOfLines={1}>
            {offerName}
          </Text>
        ) : null}
        {substitute ? <Text style={styles.maybe}>{t.proposals.otherBrand}</Text> : null}
        {isMaybeMatch(slot.confidence, verdict) ? (
          <Text style={styles.maybe}>{tn.match.maybe}</Text>
        ) : null}
        <PromoChips tags={slot.promos} today={today} />
        {actionable ? (
          <MatchActions
            itemNorm={itemNorm!}
            store={store}
            externalKey={externalKey!}
            verdict={verdict}
            onVerdict={onVerdict}
          />
        ) : null}
      </View>
    </View>
  );
});
