import { memo } from 'react';
import { Text, View } from 'react-native';
import type { SaleMatch, StoreId } from '../../sync/saleMatches/types';
import { formatMoneyUah } from '../../util/units';
import { tn } from '../../i18n/notify';
import { colors } from '../../theme';
import { CopyableTitle } from './CopyableTitle';
import { IconButton } from './IconButton';
import { canChoose, saveLine, type Verdict, type VerdictRequest } from './logic';
import { ShopSlot } from './ShopSlot';
import { styles } from './styles';

export const SaleCard = memo(function SaleCard({
  match,
  silpoVerdict,
  atbVerdict,
  onCopied,
  onVerdict,
  onPick,
  alertCents,
  onAlert,
}: {
  match: SaleMatch;
  silpoVerdict: Verdict;
  atbVerdict: Verdict;
  onCopied: (msg: string) => void;
  onVerdict: (request: VerdictRequest) => void;
  onPick: (match: SaleMatch, store: StoreId) => void;
  /** Threshold of this item's price alert, if set. */
  alertCents?: number | null;
  onAlert?: (match: SaleMatch) => void;
}) {
  const save = saveLine(match);
  const shop = (store: StoreId, verdict: Verdict) => (
    <ShopSlot
      store={store}
      itemName={match.itemName}
      itemNorm={match.itemNorm}
      slot={{
        priceCents: match[`${store}PriceCents`],
        oldPriceCents: match[`${store}OldPriceCents`],
        onSale: match[`${store}OnSale`],
        imageUrl: match[`${store}ImageUrl`],
        unitLabel: match[`${store}UnitLabel`],
        offerName: match[`${store}Offer`],
        externalKey: match[`${store}ExternalKey`] ?? null,
        confidence: match[`${store}Confidence`] ?? null,
        substitute: Boolean(match[`${store}Substitute`]),
        verdict,
        promos: match[`${store}Promos`] ?? [],
        productId: match[`${store}ProductId`] ?? null,
      }}
      canPick={
        Boolean(match.itemNorm) &&
        canChoose(match[`${store}Alternatives`] ?? [], match[`${store}PriceCents`] != null)
      }
      onVerdict={onVerdict}
      onPick={() => onPick(match, store)}
    />
  );

  return (
    <View style={styles.card}>
      <View style={styles.titleRow}>
        <View style={styles.titleGrow}>
          <CopyableTitle name={match.itemName} onCopied={onCopied} />
        </View>
        {onAlert ? (
          <IconButton
            name={alertCents ? 'notifications' : 'notifications-outline'}
            color={alertCents ? colors.primary : colors.muted}
            label={tn.alert.bell}
            selected={Boolean(alertCents)}
            onPress={() => onAlert(match)}
          />
        ) : null}
      </View>
      {alertCents ? <Text style={styles.meta}>{tn.alert.saved(alertCents)}</Text> : null}
      <Text style={styles.meta}>
        Часто купуєте · востаннє {formatMoneyUah(match.lastPriceCents)}
        {match.receiptCount > 0 ? ` · ${match.receiptCount} чеків` : ''}
      </Text>
      <View style={styles.priceRow}>
        {shop('silpo', silpoVerdict)}
        {shop('atb', atbVerdict)}
      </View>
      {save ? <Text style={styles.save}>{save}</Text> : null}
    </View>
  );
});
