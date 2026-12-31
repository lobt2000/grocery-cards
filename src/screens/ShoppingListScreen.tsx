import { useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Toast } from '../components/proposals/Toast';
import { CatalogResults } from '../components/shopping/CatalogResults';
import { Button } from '../components/ui/Button';
import { TextField } from '../components/ui/TextField';
import { useCatalogSearch } from '../hooks/useCatalogSearch';
import { useShoppingList } from '../hooks/useShoppingList';
import { ts } from '../i18n/shopping';
import { t } from '../i18n/uk';
import type { SaleBadge, ShoppingFilter, ShoppingRow } from '../shopping/list';
import { colors, radius, spacing, textStyles, tint } from '../theme';
import { formatMoneyUah } from '../util/units';

const STORE = {
  silpo: { label: t.stores.silpo, color: colors.silpo },
  atb: { label: t.stores.atb, color: colors.atb },
} as const;

const FILTERS: { key: ShoppingFilter; label: string; color: string }[] = [
  { key: 'all', label: ts.filterAll, color: colors.primary },
  { key: 'silpo', label: STORE.silpo.label, color: colors.silpo },
  { key: 'atb', label: STORE.atb.label, color: colors.atb },
];

function badgeText(b: SaleBadge): string {
  const base = `${STORE[b.store].label} · ${ts.onSale}`;
  return b.cents ? `${base} ${formatMoneyUah(b.cents)}` : base;
}

type ListSection = { key: string; title: string; data: ShoppingRow[] };

export function ShoppingListScreen() {
  const list = useShoppingList();
  const [text, setText] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const search = useCatalogSearch(text);

  const submit = () => {
    const value = text;
    if (!value.trim()) return;
    setText('');
    void list.add(value);
  };

  const sections: ListSection[] = [
    { key: 'toBuy', title: ts.toBuy, data: list.toBuy },
    ...(list.inBasket.length ? [{ key: 'inBasket', title: ts.inBasket, data: list.inBasket }] : []),
    ...(list.hidden.length
      ? [{ key: 'hidden', title: ts.hidden(list.hidden.length), data: showHidden ? list.hidden : [] }]
      : []),
  ];

  const emptyText = !list.hasHistory
    ? ts.emptyNoHistory
    : list.filter === 'all'
      ? ts.emptyNothing
      : ts.emptyFilter;

  const renderHidden = (item: ShoppingRow) => (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={ts.restoreHint}
      onPress={() => void list.unhide(item)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Ionicons name="arrow-undo-outline" size={24} color={colors.primary} />
      <View style={styles.rowBody}>
        <Text style={[styles.name, styles.hiddenName]} numberOfLines={2}>
          {item.title}
        </Text>
        {item.subtitle ? <Text style={styles.meta}>{`${item.subtitle} · ${ts.restoreHint}`}</Text> : null}
      </View>
    </Pressable>
  );

  const renderRow = ({ item, section }: { item: ShoppingRow; section: ListSection }) => {
    if (section.key === 'hidden') return renderHidden(item);
    // Long-press: hide a predicted item until its next expected purchase, delete one the user added.
    const longPress =
      item.source === 'manual'
        ? { run: () => void list.remove(item), label: ts.removeA11y, hint: ts.removeA11yHint }
        : item.checked
          ? null
          : { run: () => void list.snooze(item), label: ts.snoozeA11y, hint: ts.snoozeA11yHint };
    return (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.checked }}
        accessibilityHint={longPress?.hint}
        accessibilityActions={longPress ? [{ name: 'activate' }, { name: 'longpress', label: longPress.label }] : undefined}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'longpress') longPress?.run();
          else if (e.nativeEvent.actionName === 'activate') void list.toggle(item);
        }}
        onPress={() => void list.toggle(item)}
        onLongPress={longPress?.run}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <Ionicons
          name={item.checked ? 'checkmark-circle' : 'ellipse-outline'}
          size={26}
          color={item.checked ? colors.primary : colors.muted}
        />
        <View style={styles.rowBody}>
          <Text style={[styles.name, item.checked && styles.done]} numberOfLines={2}>
            {item.title}
          </Text>
          {item.subtitle ? <Text style={styles.meta}>{item.subtitle}</Text> : null}
          {item.sales.length ? (
            <View style={styles.badges}>
              {item.sales.map((b) => (
                <Text
                  key={b.store}
                  style={[styles.badge, { color: STORE[b.store].color, backgroundColor: tint(STORE[b.store].color) }]}
                >
                  {badgeText(b)}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      </Pressable>
    );
  };

  const header = (
    <View>
      <View style={styles.addRow}>
        <View style={styles.input}>
          {/* The keyboard's button only closes it: results are already on screen. «Додати» adds the text. */}
          <TextField
            value={text}
            onChangeText={setText}
            placeholder={ts.addPlaceholder}
            returnKeyType="search"
            style={styles.inputText}
          />
          {text ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={ts.clear}
              onPress={() => setText('')}
              hitSlop={8}
              style={styles.clear}
            >
              <Ionicons name="close-circle" size={20} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
        <Button label={ts.add} onPress={submit} disabled={!text.trim()} style={styles.addButton} />
      </View>
      <View style={styles.filters}>
        {FILTERS.map((f) => {
          const active = list.filter === f.key;
          return (
            <Pressable
              key={f.key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => list.setFilter(f.key)}
              style={[styles.chip, active && { borderColor: f.color, backgroundColor: tint(f.color) }]}
            >
              <Text style={[styles.chipText, active && { color: f.color }]}>{f.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {search.active ? null : <Text style={styles.hint}>{ts.rowHint}</Text>}
      {list.error ? <Text style={styles.error}>{list.error}</Text> : null}
    </View>
  );

  const results = search.active
    ? (['silpo', 'atb'] as const)
        .filter((s) => list.filter === 'all' || list.filter === s)
        .map((s) => (
          <CatalogResults
            key={`${s}:${text.trim()}`}
            label={STORE[s].label}
            color={STORE[s].color}
            results={search[s]}
            added={list.added}
            onAdd={(item) => {
              Keyboard.dismiss(); // the undo toast would be under it
              void list.addFromCatalog(item);
            }}
            onRetry={() => search.retry(s)}
          />
        ))
    : null;

  if (list.loading) {
    return (
      <View style={[styles.root, styles.center]}>
        {list.error ? (
          <Text style={[styles.error, styles.padded]}>{list.error}</Text>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <SectionList
        style={styles.root}
        contentContainerStyle={styles.content}
        sections={search.active ? [] : sections}
        keyExtractor={(r) => r.key}
        renderItem={renderRow}
        ListHeaderComponent={header}
        ListFooterComponent={results ? <View>{results}</View> : undefined}
        keyboardShouldPersistTaps="handled"
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) =>
          section.key === 'hidden' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showHidden }}
              onPress={() => setShowHidden((v) => !v)}
              style={styles.hiddenHeader}
            >
              <Text style={[styles.section, styles.hiddenTitle]}>{section.title}</Text>
              <Ionicons name={showHidden ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
            </Pressable>
          ) : (
            <Text style={styles.section}>{section.title}</Text>
          )
        }
        renderSectionFooter={({ section }) =>
          section.key === 'toBuy' && section.data.length === 0 ? <Text style={styles.empty}>{emptyText}</Text> : null
        }
      />
      <Toast toast={list.toast} onHide={list.hideToast} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  content: { padding: spacing.xl, paddingBottom: 48 },
  addRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  input: { flex: 1 },
  inputText: { paddingRight: 40 },
  clear: { position: 'absolute', right: 12, top: 15 },
  addButton: { minHeight: 50 },
  filters: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },
  chip: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipText: { color: colors.muted, fontWeight: '700' },
  hint: { ...textStyles.caption, marginBottom: spacing.sm },
  error: { color: colors.danger, marginBottom: spacing.sm },
  padded: { padding: spacing.xl, textAlign: 'center' },
  section: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: spacing.md, marginBottom: 10 },
  row: {
    minHeight: 56,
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
  rowBody: { flex: 1 },
  name: { color: colors.text, fontWeight: '700', fontSize: 15 },
  done: { color: colors.muted, textDecorationLine: 'line-through' },
  hiddenHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  hiddenTitle: { color: colors.muted },
  hiddenName: { color: colors.muted },
  meta: { ...textStyles.caption, marginTop: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.xs },
  badge: {
    fontSize: 12,
    fontWeight: '700',
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  empty: { color: colors.muted, lineHeight: 20, marginBottom: spacing.lg },
});
