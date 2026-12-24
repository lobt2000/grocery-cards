/** Картка «Часто купую»: дії з товаром і по одному варіанту з кожної мережі. */
import { memo } from 'react';
import { Text, View } from 'react-native';
import { t } from '../../i18n/uk';
import type { StoreId } from '../../sync/saleMatches/types';
import { colors } from '../../theme';
import { CopyableTitle } from './CopyableTitle';
import { purchasesLine } from './display';
import { IconButton } from './IconButton';
import { ItemThumb } from './ItemThumb';
import { canChoose, type OftenItem, type Slot, type VerdictRequest } from './logic';
import { StoreRow } from './StoreRow';
import { styles } from './styles';

export const OftenCard = memo(function OftenCard({
  item,
  imageUrl,
  today,
  silpo,
  atb,
  bestShop,
  pricingBusy,
  onCopied,
  onVerdict,
  onPick,
  onBookmark,
  onRemove,
}: {
  item: OftenItem;
  /** Картинка товару (одна на всі вкладки). */
  imageUrl: string | null;
  today: string;
  silpo: Slot;
  atb: Slot;
  /** Де дешевше за даними цін; позначка лише коли ціни є в обох. */
  bestShop: StoreId | null;
  pricingBusy: boolean;
  onCopied: (msg: string) => void;
  onVerdict: (request: VerdictRequest) => void;
  onPick: (itemNorm: string, store: StoreId, slot: Slot) => void;
  onBookmark: (normName: string) => void;
  onRemove: (item: OftenItem) => void;
}) {
  const bookmarked = Boolean(item.bookmarked_at);
  const bothPriced = silpo.priceCents != null && atb.priceCents != null;
  const row = (store: StoreId, slot: Slot) => (
    <StoreRow
      store={store}
      itemName={item.display_name}
      itemNorm={item.norm_name}
      slot={slot}
      canPick={canChoose(slot.alternatives, slot.priceCents != null)}
      searching={pricingBusy}
      best={bothPriced && bestShop === store}
      today={today}
      onVerdict={onVerdict}
      onPick={() => onPick(item.norm_name, store, slot)}
    />
  );

  return (
    <View style={styles.card}>
      <View style={styles.itemHeader}>
        <ItemThumb uri={imageUrl} name={item.display_name} />
        <View style={styles.itemBody}>
          <CopyableTitle name={item.display_name} onCopied={onCopied} />
          {bookmarked || item.starred_at ? (
            <View style={styles.badges}>
              {bookmarked ? <Text style={styles.badge}>{t.proposals.bookmarked}</Text> : null}
              {item.starred_at ? <Text style={styles.badge}>{t.proposals.starred}</Text> : null}
            </View>
          ) : null}
          <Text style={styles.meta}>{purchasesLine(item)}</Text>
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
      <View style={styles.storeRows}>
        {row('silpo', silpo)}
        {row('atb', atb)}
      </View>
    </View>
  );
});
