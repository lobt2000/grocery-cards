/** Фільтр «Акцій»: один магазин або всі, і перемикач «У магазині» (без онлайн-лише). */
import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';
import { t } from '../../i18n/uk';
import type { StoreId } from '../../sync/saleMatches/types';
import { colors } from '../../theme';
import type { SalesFilter } from './logic';
import { SHOPS } from './shops';
import { styles } from './styles';

const OPTIONS: { key: SalesFilter['store']; label: string }[] = [
  { key: 'all', label: t.proposals.filterAll },
  { key: 'silpo', label: SHOPS.silpo.name },
  { key: 'atb', label: SHOPS.atb.name },
];

export function SalesFilterChips({
  value,
  onChange,
  counts,
}: {
  value: SalesFilter;
  onChange: (next: SalesFilter) => void;
  counts: Record<'all' | StoreId, number>;
}) {
  return (
    <View style={styles.filterRow} accessibilityRole="radiogroup">
      {OPTIONS.map(({ key, label }) => {
        const on = value.store === key;
        return (
          <Pressable
            key={key}
            style={[styles.filterChip, on && styles.filterChipOn]}
            onPress={() => onChange({ ...value, store: key })}
            hitSlop={4}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
          >
            <Text style={[styles.filterText, on && styles.filterTextOn]}>
              {label} {counts[key]}
            </Text>
          </Pressable>
        );
      })}
      <Pressable
        style={[styles.filterChip, value.inStore && styles.filterChipOn]}
        onPress={() => onChange({ ...value, inStore: !value.inStore })}
        hitSlop={4}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: value.inStore }}
        accessibilityHint={t.proposals.filterInStoreHint}
      >
        <Ionicons
          name="storefront-outline"
          size={14}
          color={value.inStore ? colors.primary : colors.muted}
        />
        <Text style={[styles.filterText, value.inStore && styles.filterTextOn]}>
          {t.proposals.filterInStore}
        </Text>
      </Pressable>
    </View>
  );
}
