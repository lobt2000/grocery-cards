import { memo } from 'react';
import { Image, Text, View } from 'react-native';
import { tn } from '../../i18n/notify';
import type { SaleMatch, StoreId } from '../../sync/saleMatches/types';
import { colors } from '../../theme';
import { formatMoneyUah } from '../../util/units';
import { CopyableTitle } from './CopyableTitle';
import { isMaybeMatch, saveLine, type Verdict, type VerdictRequest } from './logic';
import { MatchActions } from './MatchActions';
import { shopUnavailableReason } from './shopReason';
import { styles } from './styles';

const SHOPS = {
  silpo: { label: 'СІЛЬПО', accent: colors.silpo },
  atb: { label: 'АТБ', accent: colors.atb },
};

function ShopPriceBox({
  match,
  store,
  verdict,
  onVerdict,
}: {
  match: SaleMatch;
  store: StoreId;
  verdict: Verdict;
  onVerdict: (request: VerdictRequest) => void;
}) {
  const { label, accent } = SHOPS[store];
  const onSale = match[`${store}OnSale`];
  const priceCents = match[`${store}PriceCents`];
  const oldPriceCents = match[`${store}OldPriceCents`];
  const imageUrl = match[`${store}ImageUrl`];
  const unitLabel = match[`${store}UnitLabel`];
  const offer = match[`${store}Offer`];
  const externalKey = match[`${store}ExternalKey`];
  const hasLive = priceCents != null;
  const actionable = hasLive && Boolean(match.itemNorm && externalKey);
  const unavailableReason = hasLive ? null : shopUnavailableReason(match.itemName, store);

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
          <Text style={styles.saleImgLetter}>{label.charAt(0)}</Text>
        </View>
      )}
      <Text style={[styles.shop, { color: accent }]}>
        {label} · {onSale && hasLive ? 'АКЦІЯ' : 'зараз'}
      </Text>
      <Text style={styles.price}>
        {formatMoneyUah(priceCents)}
        {hasLive && unitLabel === '₴/кг' ? ' / кг' : ''}
      </Text>
      {onSale && hasLive && oldPriceCents != null && oldPriceCents > priceCents ? (
        <Text style={styles.was}>
          {formatMoneyUah(oldPriceCents)}
          {unitLabel === '₴/кг' ? '/кг' : ''}
        </Text>
      ) : (
        <Text style={styles.offerMuted}>
          {hasLive
            ? onSale
              ? 'промо'
              : (unitLabel ?? 'каталог')
            : (unavailableReason ?? 'немає збігу')}
        </Text>
      )}
      {actionable && offer ? (
        <Text style={styles.offerName} numberOfLines={2}>
          {offer}
        </Text>
      ) : null}
      {hasLive && isMaybeMatch(match[`${store}Confidence`], verdict) ? (
        <Text style={styles.maybe}>{tn.match.maybe}</Text>
      ) : null}
      {actionable ? (
        <MatchActions
          itemNorm={match.itemNorm!}
          store={store}
          externalKey={externalKey!}
          verdict={verdict}
          onVerdict={onVerdict}
        />
      ) : null}
    </View>
  );
}

export const SaleCard = memo(function SaleCard({
  match,
  silpoVerdict,
  atbVerdict,
  onCopied,
  onVerdict,
}: {
  match: SaleMatch;
  silpoVerdict: Verdict;
  atbVerdict: Verdict;
  onCopied: (msg: string) => void;
  onVerdict: (request: VerdictRequest) => void;
}) {
  const save = saveLine(match);
  return (
    <View style={styles.card}>
      <CopyableTitle name={match.itemName} onCopied={onCopied} />
      <Text style={styles.meta}>
        Часто купуєте · востаннє {formatMoneyUah(match.lastPriceCents)}
        {match.receiptCount > 0 ? ` · ${match.receiptCount} чеків` : ''}
      </Text>
      <View style={styles.priceRow}>
        <ShopPriceBox match={match} store="silpo" verdict={silpoVerdict} onVerdict={onVerdict} />
        <ShopPriceBox match={match} store="atb" verdict={atbVerdict} onVerdict={onVerdict} />
      </View>
      {save ? <Text style={styles.save}>{save}</Text> : null}
    </View>
  );
});
