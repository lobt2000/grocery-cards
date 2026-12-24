import { memo } from 'react';
import { Text, View } from 'react-native';
import { tn } from '../../i18n/notify';
import type { SaleMatch, StoreId } from '../../sync/saleMatches/types';
import { colors } from '../../theme';
import { CopyableTitle } from './CopyableTitle';
import { purchasesLine } from './display';
import { IconButton } from './IconButton';
import { ItemThumb } from './ItemThumb';
import { canChoose, saveLine, type Verdict, type VerdictRequest } from './logic';
import { StoreRow } from './StoreRow';
import { styles } from './styles';

export const SaleCard = memo(function SaleCard({
  match,
  imageUrl,
  today,
  silpoVerdict,
  atbVerdict,
  onCopied,
  onVerdict,
  onPick,
  alertCents,
  onAlert,
}: {
  match: SaleMatch;
  /** Картинка товару (одна на всі вкладки). */
  imageUrl: string | null;
  /** 'YYYY-MM-DD' — для дат акцій. */
  today: string;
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
  const bothPriced = match.silpoPriceCents != null && match.atbPriceCents != null;
  const row = (store: StoreId, verdict: Verdict) => (
    <StoreRow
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
      best={bothPriced && match.bestShop === store && match[`${store}OnSale`]}
      today={today}
      onVerdict={onVerdict}
      onPick={() => onPick(match, store)}
    />
  );

  return (
    <View style={styles.card}>
      <View style={styles.itemHeader}>
        <ItemThumb uri={imageUrl} name={match.itemName} />
        <View style={styles.itemBody}>
          <CopyableTitle name={match.itemName} onCopied={onCopied} />
          <Text style={styles.meta}>
            {purchasesLine({
              receipt_count: match.receiptCount,
              last_price_cents: match.lastPriceCents,
            })}
          </Text>
          {alertCents ? <Text style={styles.meta}>{tn.alert.saved(alertCents)}</Text> : null}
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
      <View style={styles.storeRows}>
        {row('silpo', silpoVerdict)}
        {row('atb', atbVerdict)}
      </View>
      {save ? <Text style={styles.save}>{save}</Text> : null}
    </View>
  );
});
