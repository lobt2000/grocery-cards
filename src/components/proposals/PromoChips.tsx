/** Теги акції (де діє) і дати найближчого завершення. Минулі теги не показуємо. */
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { memo } from 'react';
import { Text, View } from 'react-native';
import { isTagEnded } from '../../sync/saleMatches/promos';
import type { PromoTag, PromoWhere } from '../../sync/saleMatches/types';
import { colors } from '../../theme';
import { promoDateText, soonestTag } from './display';
import { styles } from './styles';

const ICONS: Partial<Record<PromoWhere, ComponentProps<typeof Ionicons>['name']>> = {
  online: 'globe-outline',
  app: 'phone-portrait-outline',
  card: 'card-outline',
};

function Chip({ tag }: { tag: PromoTag }) {
  const online = tag.where === 'online';
  const color = online ? colors.warn : colors.text;
  const icon = tag.where ? ICONS[tag.where] : undefined;
  return (
    <View style={[styles.chip, online && { borderColor: colors.warn }]}>
      {icon ? <Ionicons name={icon} size={12} color={online ? colors.warn : colors.muted} /> : null}
      <Text style={[styles.chipText, { color }]} numberOfLines={1} ellipsizeMode="tail">
        {tag.label}
        {tag.note ? ` · ${tag.note}` : ''}
      </Text>
    </View>
  );
}

export const PromoChips = memo(function PromoChips({
  tags,
  today,
}: {
  tags: readonly PromoTag[];
  today: string;
}) {
  const visible = tags.filter((tag) => !isTagEnded(tag, today));
  if (!visible.length) return null;
  const soonest = soonestTag(visible, today);
  const dates = soonest ? promoDateText(soonest, today) : null;
  return (
    <View>
      <View style={styles.chips}>
        {visible.map((tag) => (
          <Chip key={tag.key} tag={tag} />
        ))}
      </View>
      {dates ? <Text style={styles.promoDate}>{dates}</Text> : null}
    </View>
  );
});
