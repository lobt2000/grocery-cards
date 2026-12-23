/** Картка «Часто купую»: дії з товаром і по одному варіанту з кожної мережі. */
import { memo } from 'react';
import { Text, View } from 'react-native';
import { t } from '../../i18n/uk';
import type { StoreId } from '../../sync/saleMatches/types';
import { colors } from '../../theme';
import { formatMoneyUah } from '../../util/units';
import { CopyableTitle } from './CopyableTitle';
import { IconButton } from './IconButton';
import { canChoose, type OftenItem, type Slot, type VerdictRequest } from './logic';
import { ShopSlot } from './ShopSlot';
import { styles } from './styles';

export const OftenCard = memo(function OftenCard({
  item,
  silpo,
  atb,
  pricingBusy,
  onCopied,
  onVerdict,
  onPick,
  onBookmark,
  onRemove,
}: {
  item: OftenItem;
  silpo: Slot;
  atb: Slot;
  pricingBusy: boolean;
  onCopied: (msg: string) => void;
  onVerdict: (request: VerdictRequest) => void;
  onPick: (itemNorm: string, store: StoreId, slot: Slot) => void;
  onBookmark: (normName: string) => void;
  onRemove: (item: OftenItem) => void;
}) {
  const bookmarked = Boolean(item.bookmarked_at);
  const shop = (store: StoreId, slot: Slot) => (
    <ShopSlot
      store={store}
      itemName={item.display_name}
      itemNorm={item.norm_name}
      slot={slot}
      canPick={canChoose(slot.alternatives, slot.priceCents != null)}
      searching={pricingBusy}
      onVerdict={onVerdict}
      onPick={() => onPick(item.norm_name, store, slot)}
    />
  );

  return (
    <View style={styles.card}>
      <View style={styles.itemHeader}>
        <View style={styles.itemBody}>
          <CopyableTitle name={item.display_name} onCopied={onCopied} />
          {bookmarked || item.starred_at ? (
            <View style={styles.badges}>
              {bookmarked ? <Text style={styles.badge}>{t.proposals.bookmarked}</Text> : null}
              {item.starred_at ? <Text style={styles.badge}>{t.proposals.starred}</Text> : null}
            </View>
          ) : null}
          <Text style={styles.meta}>
            {item.receipt_count} чеків · к-сть≈{item.buy_count} · востаннє{' '}
            {formatMoneyUah(item.last_price_cents)}
          </Text>
        </View>
        <IconButton
          name={bookmarked ? 'bookmark' : 'bookmark-outline'}
          color={bookmarked ? colors.primary : colors.muted}
          label={bookmarked ? t.proposals.unbookmark : t.proposals.bookmark}
          selected={bookmarked}
          onPress={() => onBookmark(item.norm_name)}
        />
        <IconButton
          name="remove-circle-outline"
          color={colors.muted}
          label={t.proposals.removeFromOften}
          onPress={() => onRemove(item)}
        />
      </View>
      <View style={styles.priceRow}>
        {shop('silpo', silpo)}
        {shop('atb', atb)}
      </View>
    </View>
  );
});
