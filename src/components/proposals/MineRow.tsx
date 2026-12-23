/** Рядок «Мої товари»: вся історія покупок; зірка додає в «Часто купую». */
import { memo } from 'react';
import { Image, Text, View } from 'react-native';
import { t } from '../../i18n/uk';
import { colors } from '../../theme';
import { formatMoneyUah } from '../../util/units';
import { CopyableTitle } from './CopyableTitle';
import { IconButton } from './IconButton';
import type { OftenItem } from './logic';
import { styles } from './styles';

export const MineRow = memo(function MineRow({
  item,
  imageUrl,
  onCopied,
  onStar,
}: {
  item: OftenItem;
  imageUrl: string | null;
  onCopied: (msg: string) => void;
  onStar: (normName: string) => void;
}) {
  const starred = Boolean(item.starred_at);
  return (
    <View style={[styles.card, styles.itemHeader, styles.mineRow]}>
      {imageUrl ? (
        <Image source={{ uri: imageUrl }} style={styles.variantImg} resizeMode="contain" />
      ) : (
        <View style={[styles.variantImg, styles.variantImgEmpty]}>
          <Text style={styles.variantImgLetter}>
            {item.display_name.trim().charAt(0).toUpperCase() || '?'}
          </Text>
        </View>
      )}
      <View style={styles.itemBody}>
        <CopyableTitle name={item.display_name} onCopied={onCopied} />
        {starred ? (
          <View style={styles.badges}>
            <Text style={styles.badge}>{t.proposals.starred}</Text>
          </View>
        ) : null}
        <Text style={styles.meta}>
          {item.receipt_count} чеків · к-сть≈{item.buy_count}
          {item.last_price_cents != null
            ? ` · востаннє ${formatMoneyUah(item.last_price_cents)}`
            : ''}
        </Text>
      </View>
      <IconButton
        name={starred ? 'star' : 'star-outline'}
        color={starred ? colors.primary : colors.muted}
        label={starred ? t.proposals.unstar : t.proposals.star}
        selected={starred}
        onPress={() => onStar(item.norm_name)}
      />
    </View>
  );
});
