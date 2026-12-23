import { memo } from 'react';
import { Text, View } from 'react-native';
import type { SaleMatch, StoreId } from '../../sync/saleMatches/types';
import { formatMoneyUah } from '../../util/units';
import { CopyableTitle } from './CopyableTitle';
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
}: {
  match: SaleMatch;
  silpoVerdict: Verdict;
  atbVerdict: Verdict;
  onCopied: (msg: string) => void;
  onVerdict: (request: VerdictRequest) => void;
  onPick: (match: SaleMatch, store: StoreId) => void;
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
      <CopyableTitle name={match.itemName} onCopied={onCopied} />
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
