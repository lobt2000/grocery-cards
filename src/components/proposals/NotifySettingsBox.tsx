import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Linking, Pressable, Switch, Text, View } from 'react-native';
import { tn } from '../../i18n/notify';
import type { PriceAlert } from '../../notifications/priceAlerts';
import { colors } from '../../theme';
import { styles } from './styles';
import { useNotifySettings } from './useNotifySettings';

const ROWS = [
  { key: 'immediate', label: tn.notify.immediate },
  { key: 'digest', label: tn.notify.digest },
  { key: 'monthly', label: tn.notify.monthly },
] as const;

type Props = {
  /** Saved «ціна ≤ X» alerts, shown so they can be changed even when the item isn't on sale. */
  priceAlerts?: PriceAlert[];
  onEditAlert?: (alert: PriceAlert) => void;
};

/** Згорнуто: один рядок «Сповіщення · N з 3»; торкання розгортає налаштування. */
export function NotifySettingsBox({ priceAlerts = [], onEditAlert }: Props) {
  const { settings, granted, unavailable, saving, error, toggle } = useNotifySettings();
  const [open, setOpen] = useState(false);
  const denied = !unavailable && settings?.prompted === true && !granted;
  const isOn = (key: (typeof ROWS)[number]['key']) =>
    !unavailable && granted && Boolean(settings?.[key]);
  const onCount = ROWS.filter((r) => isOn(r.key)).length;

  return (
    <View style={styles.notifyBox}>
      <Pressable
        style={styles.notifyHeader}
        onPress={() => setOpen((v) => !v)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.notifyTitle}>{tn.notify.collapsed(onCount, ROWS.length)}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
      </Pressable>
      {open ? (
        <>
          {ROWS.map(({ key, label }) => (
            <View key={key} style={styles.notifyRow}>
              <Text style={styles.notifyLabel}>{label}</Text>
              <Switch
                value={isOn(key)}
                onValueChange={(value) => toggle(key, value)}
                disabled={unavailable || saving || !settings}
                trackColor={{ false: colors.border, true: colors.primary }}
                accessibilityLabel={label}
              />
            </View>
          ))}
          {priceAlerts.length > 0 ? (
            <>
              <Text style={styles.notifyTitle}>{tn.alert.listTitle}</Text>
              {priceAlerts.map((a) => (
                <Pressable
                  key={a.key}
                  onPress={() => onEditAlert?.(a)}
                  accessibilityRole="button"
                  accessibilityHint={tn.alert.listHint}
                  style={styles.notifyRow}
                >
                  <Text style={styles.notifyLabel}>{tn.alert.listRow(a.name, a.thresholdCents)}</Text>
                </Pressable>
              ))}
              <Text style={styles.notifyHint}>{tn.alert.listHint}</Text>
            </>
          ) : null}
          {unavailable ? <Text style={styles.notifyHint}>{tn.notify.unavailable}</Text> : null}
          {error ? <Text style={styles.notifyHint}>{error}</Text> : null}
          {denied ? (
            <Pressable onPress={() => void Linking.openSettings()}>
              <Text style={styles.notifyHint}>{tn.notify.needPermission}</Text>
              <Text style={styles.notifyLink}>{tn.notify.openSettings}</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
