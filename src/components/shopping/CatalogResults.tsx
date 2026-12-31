import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { StoreResults } from '../../hooks/useCatalogSearch';
import { ts } from '../../i18n/shopping';
import type { CatalogItem } from '../../shopping/catalogSearch';
import { colors, radius, spacing, textStyles } from '../../theme';
import { formatMoneyUah } from '../../util/units';
import { ItemThumb } from '../proposals/ItemThumb';

const COLLAPSED = 5;

type Props = {
  label: string;
  color: string;
  results: StoreResults;
  /** Names already on the list (normalized). */
  added: ReadonlySet<string>;
  onAdd: (item: CatalogItem) => void;
  onRetry: () => void;
};

/** One shop's search results; a tap adds the product to the list. Remount (key) per query. */
export function CatalogResults({ label, color, results, added, onAdd, onRetry }: Props) {
  const [all, setAll] = useState(false);
  const { status, items } = results;
  const shown = all ? items : items.slice(0, COLLAPSED);
  return (
    <View style={styles.root}>
      <Text style={[styles.title, { color }]}>{label}</Text>
      {status === 'loading' ? <ActivityIndicator color={color} style={styles.spinner} /> : null}
      {status === 'error' ? (
        <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retry}>
          <Text style={styles.note}>{ts.searchFailed}</Text>
        </Pressable>
      ) : null}
      {status === 'ready' && !items.length ? <Text style={styles.note}>{ts.searchEmpty}</Text> : null}
      {shown.map((item) => {
        const has = added.has(item.normName);
        const unit = item.perKg ? ts.perKg : '';
        return (
          <Pressable
            key={item.key}
            accessibilityRole="button"
            accessibilityState={{ selected: has }}
            accessibilityHint={has ? ts.alreadyAdded : ts.addHint}
            onPress={() => {
              if (!has) onAdd(item);
            }}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <ItemThumb uri={item.imageUrl} name={item.name} size={48} />
            <View style={styles.body}>
              <Text style={styles.name} numberOfLines={3}>
                {item.name}
              </Text>
              <Text style={styles.price}>
                {`${formatMoneyUah(item.cents)}${unit}`}
                {item.oldCents ? '  ' : null}
                {item.oldCents ? <Text style={styles.old}>{formatMoneyUah(item.oldCents)}</Text> : null}
              </Text>
            </View>
            <Ionicons
              name={has ? 'checkmark-circle' : 'add-circle-outline'}
              size={26}
              color={has ? colors.primary : color}
            />
          </Pressable>
        );
      })}
      {!all && items.length > COLLAPSED ? (
        <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={styles.more}>
          <Text style={[styles.moreText, { color }]}>{ts.showAll(items.length)}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { marginTop: spacing.md },
  title: { fontSize: 18, fontWeight: '800', marginBottom: 10 },
  spinner: { alignSelf: 'flex-start', marginVertical: spacing.sm },
  note: { color: colors.muted, lineHeight: 20 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: spacing.sm,
  },
  pressed: { opacity: 0.7 },
  body: { flex: 1 },
  name: { color: colors.text, fontWeight: '700', fontSize: 15 },
  price: { color: colors.text, marginTop: 2 },
  old: { ...textStyles.caption, textDecorationLine: 'line-through' },
  retry: { minHeight: 44, justifyContent: 'center' },
  more: { minHeight: 44, justifyContent: 'center' },
  moreText: { fontWeight: '700' },
});
