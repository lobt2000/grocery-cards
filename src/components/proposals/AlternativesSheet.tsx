/** Нижня шторка вибору варіанта з каталогу. */
import { Image, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../../i18n/uk';
import type { CatalogVariant, StoreId } from '../../sync/saleMatches/types';
import { spacing } from '../../theme';
import { formatMoneyUah } from '../../util/units';
import { variantKey, variantPrices } from './logic';
import { SHOPS } from './ShopSlot';
import { styles } from './styles';

export type PickerState = {
  itemNorm: string;
  store: StoreId;
  alternatives: CatalogVariant[];
  selectedKey: string | null;
};

function VariantRow({
  variant: v,
  selected,
  onPress,
}: {
  variant: CatalogVariant;
  selected: boolean;
  onPress: () => void;
}) {
  const { price, old, onSale, unitLabel } = variantPrices(v);
  const perKg = unitLabel === '₴/кг';
  const accent = SHOPS[v.store].accent;
  return (
    <Pressable
      style={[styles.sheetRow, selected && { borderColor: accent, backgroundColor: accent + '22' }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      {v.imageUrl ? (
        <Image source={{ uri: v.imageUrl }} style={styles.variantImg} resizeMode="contain" />
      ) : (
        <View style={[styles.variantImg, styles.variantImgEmpty]}>
          <Text style={styles.variantImgLetter}>
            {(v.brand ?? v.name).trim().charAt(0).toUpperCase() || '?'}
          </Text>
        </View>
      )}
      <View style={styles.itemBody}>
        <Text style={styles.variantName} numberOfLines={2}>
          {v.name}
        </Text>
        <Text style={styles.variantMeta}>
          {v.brand ? `${v.brand} · ` : ''}
          {v.byWeight ? 'вагове · ' : ''}
          {unitLabel}
          {v.pricedPer100g ? ' · з ₴/100 г ×10' : ''}
          {onSale ? ' · акція' : ''}
          {v.substitute ? ` · ${t.proposals.otherBrand}` : ''}
        </Text>
        <Text style={styles.variantPrice}>
          {formatMoneyUah(price)}
          {perKg && price != null ? ' / кг' : ''}
          {old != null && price != null && old > price
            ? `  (було ${formatMoneyUah(old)}${perKg ? '/кг' : ''})`
            : ''}
        </Text>
        {v.byWeight && v.pricedPer100g && v.priceCents != null ? (
          <Text style={styles.variantNorm}>у каталозі {formatMoneyUah(v.priceCents)} / 100 г</Text>
        ) : null}
        {v.byWeight && !v.pricedPer100g && v.shelfPer100gCents != null ? (
          <Text style={styles.variantNorm}>
            на вітрині ≈ {formatMoneyUah(v.shelfPer100gCents)} / 100 г
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export function AlternativesSheet({
  picker,
  onSelect,
  onClose,
}: {
  picker: PickerState | null;
  onSelect: (variant: CatalogVariant) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={picker != null} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.sheetRoot}>
        <Pressable
          style={styles.sheetBackdrop}
          onPress={onClose}
          accessibilityLabel={t.proposals.closeSheet}
        />
        {picker ? (
          <View style={[styles.sheet, { paddingBottom: spacing.lg + insets.bottom }]}>
            <Text style={styles.sheetTitle}>
              {t.proposals.alternativesTitle(SHOPS[picker.store].name)}
            </Text>
            <ScrollView style={styles.sheetList}>
              {picker.alternatives.map((v, i) => (
                <VariantRow
                  key={`${variantKey(v)}#${i}`}
                  variant={v}
                  selected={variantKey(v) === picker.selectedKey}
                  onPress={() => onSelect(v)}
                />
              ))}
            </ScrollView>
            <Pressable style={styles.sheetClose} onPress={onClose} accessibilityRole="button">
              <Text style={styles.sheetCloseText}>{t.proposals.closeSheet}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
