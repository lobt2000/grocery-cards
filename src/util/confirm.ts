import { Alert } from 'react-native';
import { t } from '../i18n/uk';

/** Asks before something that can't be undone. */
export function confirmAction(title: string, body: string, action: string, onConfirm: () => void): void {
  Alert.alert(title, body, [
    { text: t.common.cancel, style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ]);
}
