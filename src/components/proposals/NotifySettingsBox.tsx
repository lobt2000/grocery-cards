import { Linking, Pressable, Switch, Text, View } from 'react-native';
import { tn } from '../../i18n/notify';
import { colors } from '../../theme';
import { styles } from './styles';
import { useNotifySettings } from './useNotifySettings';

const ROWS = [
  { key: 'immediate', label: tn.notify.immediate },
  { key: 'digest', label: tn.notify.digest },
  { key: 'monthly', label: tn.notify.monthly },
] as const;

export function NotifySettingsBox() {
  const { settings, granted, unavailable, saving, error, toggle } = useNotifySettings();
  const denied = !unavailable && settings?.prompted === true && !granted;

  return (
    <View style={styles.notifyBox}>
      <Text style={styles.notifyTitle}>{tn.notify.sectionTitle}</Text>
      {ROWS.map(({ key, label }) => (
        <View key={key} style={styles.notifyRow}>
          <Text style={styles.notifyLabel}>{label}</Text>
          <Switch
            value={!unavailable && granted && Boolean(settings?.[key])}
            onValueChange={(value) => toggle(key, value)}
            disabled={unavailable || saving || !settings}
            trackColor={{ false: colors.border, true: colors.primary }}
            accessibilityLabel={label}
          />
        </View>
      ))}
      {unavailable ? <Text style={styles.notifyHint}>{tn.notify.unavailable}</Text> : null}
      {error ? <Text style={styles.notifyHint}>{error}</Text> : null}
      {denied ? (
        <Pressable onPress={() => void Linking.openSettings()}>
          <Text style={styles.notifyHint}>{tn.notify.needPermission}</Text>
          <Text style={styles.notifyLink}>{tn.notify.openSettings}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
