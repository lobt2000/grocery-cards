import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, Text, View } from 'react-native';
import { tn } from '../../i18n/notify';
import { parseThreshold } from '../../notifications/priceAlerts';
import { Button } from '../ui/Button';
import { TextField } from '../ui/TextField';
import { styles } from './styles';

export type PriceAlertTarget = { key: string; name: string; currentCents: number | null; thresholdCents: number | null };

/** «Сповістити, коли ціна ≤ ___ ₴» for one item. */
export function PriceAlertSheet({
  target,
  onSave,
  onRemove,
  onClose,
}: {
  target: PriceAlertTarget | null;
  onSave: (target: PriceAlertTarget, thresholdCents: number) => void;
  onRemove: (target: PriceAlertTarget) => void;
  onClose: () => void;
}) {
  // Remounted per item (key in the parent), so the initial value is enough.
  const [text, setText] = useState(() =>
    target?.thresholdCents ? (target.thresholdCents / 100).toFixed(2) : '',
  );
  const cents = parseThreshold(text);

  return (
    <Modal visible={target != null} transparent animationType="slide" onRequestClose={onClose}>
      {/* Android too: edge-to-edge windows don't resize, so the keyboard would cover the sheet. */}
      <KeyboardAvoidingView style={styles.sheetRoot} behavior="padding">
        <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityLabel={tn.alert.cancel} />
        {target ? (
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle} numberOfLines={2}>
              {tn.alert.title(target.name)}
            </Text>
            {target.currentCents ? <Text style={styles.meta}>{tn.alert.current(target.currentCents)}</Text> : null}
            <TextField
              value={text}
              onChangeText={setText}
              placeholder={tn.alert.placeholder}
              keyboardType="decimal-pad"
              autoFocus
              onSubmitEditing={() => cents && onSave(target, cents)}
            />
            <Button label={tn.alert.save} onPress={() => cents && onSave(target, cents)} disabled={!cents} />
            {target.thresholdCents ? (
              <Button label={tn.alert.remove} variant="link" onPress={() => onRemove(target)} />
            ) : null}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}
