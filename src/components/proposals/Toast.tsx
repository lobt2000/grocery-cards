import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { tn } from '../../i18n/notify';
import { styles } from './styles';

export type ToastState = { id: number; text: string; onUndo?: () => void };

const DURATION_MS = 5000;

export function Toast({ toast, onHide }: { toast: ToastState | null; onHide: () => void }) {
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onHide, DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast, onHide]);

  if (!toast) return null;
  return (
    <View style={styles.toast} accessibilityLiveRegion="polite">
      <Text style={styles.toastText}>{toast.text}</Text>
      {toast.onUndo ? (
        <Pressable onPress={toast.onUndo} hitSlop={10} accessibilityRole="button">
          <Text style={styles.toastUndo}>{tn.match.undo}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
