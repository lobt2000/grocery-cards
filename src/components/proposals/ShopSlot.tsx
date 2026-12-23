/** Колонка одного магазину на картці акції та «часто купую». */
import { Image, Pressable, Text, View } from 'react-native';
import { t } from '../../i18n/uk';
import { tn } from '../../i18n/notify';
import type { StoreId } from '../../sync/saleMatches/types';
import { colors } from '../../theme';
import { formatMoneyUah } from '../../util/units';
import { isMaybeMatch, type Slot, type VerdictRequest } from './logic';
import { MatchActions } from './MatchActions';
import { shopUnavailableReason } from './shopReason';
import { styles } from './styles';

export const SHOPS = {
  silpo: { label: 'СІЛЬПО', name: 'Сільпо', accent: colors.silpo },
  atb: { label: 'АТБ', name: 'АТБ', accent: colors.atb },
};

export function ShopSlot({
  store,
  itemName,
  itemNorm,
  slot,
  canPick,
  searching = false,
  onVerdict,
  onPick,
}: {
  store: StoreId;
  itemName: string;
  itemNorm: string | undefined;
  slot: Omit<Slot, 'alternatives'>;
  canPick: boolean;
  searching?: boolean;
  onVerdict: (request: VerdictRequest) => void;
  onPick: () => void;
}) {
  const { label, accent } = SHOPS[store];
  const { priceCents, oldPriceCents, unitLabel, substitute, offerName, externalKey, verdict } = slot;
  const hasLive = priceCents != null;
  const onSale = slot.onSale && hasLive;
  const actionable = hasLive && Boolean(itemNorm && externalKey);
  const perKg = unitLabel === '₴/кг';

  return (
    <View
      style={[
        styles.priceBox,
        onSale
          ? { borderColor: accent, backgroundColor: accent + '22' }
          : { borderColor: colors.border },
      ]}
    >
      <Pressable
        onPress={onPick}
        disabled={!canPick}
        accessibilityRole={canPick ? 'button' : undefined}
      >
        {slot.imageUrl ? (
          <Image source={{ uri: slot.imageUrl }} style={styles.saleImg} resizeMode="contain" />
        ) : (
          <View style={[styles.saleImg, styles.saleImgEmpty]}>
            <Text style={styles.saleImgLetter}>{label.charAt(0)}</Text>
          </View>
        )}
        <Text style={[styles.shop, { color: accent }]}>
          {label}
          {hasLive ? ` · ${onSale ? 'АКЦІЯ' : 'зараз'}` : ''}
        </Text>
        {hasLive && substitute ? (
          <Text style={styles.maybe}>{t.proposals.otherBrand}</Text>
        ) : null}
        <Text style={styles.price}>
          {formatMoneyUah(priceCents)}
          {hasLive && perKg ? ' / кг' : ''}
        </Text>
        {onSale && oldPriceCents != null && oldPriceCents > priceCents! ? (
          <Text style={styles.was}>
            {formatMoneyUah(oldPriceCents)}
            {perKg ? '/кг' : ''}
          </Text>
        ) : (
          <Text style={styles.offerMuted}>
            {hasLive
              ? onSale
                ? 'промо'
                : (unitLabel ?? 'каталог')
              : (shopUnavailableReason(itemName, store) ?? (searching ? 'шукаю…' : 'немає збігу'))}
          </Text>
        )}
        {hasLive && offerName ? (
          <Text style={styles.offerName} numberOfLines={2}>
            {offerName}
          </Text>
        ) : null}
        {canPick ? (
          <Text style={[styles.pick, { color: accent }]}>{t.proposals.tapToChoose}</Text>
        ) : null}
      </Pressable>
      {hasLive && isMaybeMatch(slot.confidence, verdict) ? (
        <Text style={styles.maybe}>{tn.match.maybe}</Text>
      ) : null}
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
  );
}
