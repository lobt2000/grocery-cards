/** «Оновлено 10:22 · 12 акцій» і кнопка оновлення (крутилка, поки триває). */
import { ActivityIndicator, Text, View } from 'react-native';
import { t } from '../../i18n/uk';
import { colors } from '../../theme';
import { IconButton } from './IconButton';
import { styles } from './styles';

export function StatusRow({
  text,
  busy,
  onRefresh,
}: {
  text: string | null;
  busy: boolean;
  onRefresh: () => void;
}) {
  return (
    <View style={styles.statusRow}>
      <Text style={styles.statusText} numberOfLines={2}>
        {text ?? ''}
      </Text>
      {busy ? (
        <View style={styles.statusSpinner} accessibilityLabel={t.proposals.refreshing}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <IconButton name="refresh" color={colors.primary} label={t.proposals.refresh} onPress={onRefresh} />
      )}
    </View>
  );
}
