import * as Clipboard from 'expo-clipboard';
import { Pressable, Text } from 'react-native';
import { t } from '../../i18n/uk';
import { styles } from './styles';

export function CopyableTitle({
  name,
  onCopied,
}: {
  name: string;
  onCopied: (msg: string) => void;
}) {
  const copy = async () => {
    await Clipboard.setStringAsync(name);
    onCopied(t.proposals.copied(`${name.slice(0, 40)}${name.length > 40 ? '…' : ''}`));
  };
  return (
    <Pressable
      onPress={copy}
      onLongPress={copy}
      accessibilityRole="button"
      accessibilityHint={t.proposals.copyHintOnce}
    >
      <Text style={styles.cardTitle} numberOfLines={2}>
        {name}
      </Text>
    </Pressable>
  );
}
