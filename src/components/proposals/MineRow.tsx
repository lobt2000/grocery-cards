/** Рядок «Мої товари»: вся історія покупок; зірка додає в «Часто купую». */
import { memo } from 'react';
import { Text, View } from 'react-native';
import { t } from '../../i18n/uk';
import { colors } from '../../theme';
import { CopyableTitle } from './CopyableTitle';
import { purchasesLine } from './display';
import { IconButton } from './IconButton';
import { ItemThumb } from './ItemThumb';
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
      <ItemThumb uri={imageUrl} name={item.display_name} />
      <View style={styles.itemBody}>
        <CopyableTitle name={item.display_name} onCopied={onCopied} />
        {starred ? (
          <View style={styles.badges}>
            <Text style={styles.badge}>{t.proposals.starred}</Text>
          </View>
        ) : null}
        <Text style={styles.meta}>{purchasesLine(item)}</Text>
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
