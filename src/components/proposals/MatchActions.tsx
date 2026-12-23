import { memo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { tn } from '../../i18n/notify';
import type { StoreId } from '../../sync/saleMatches/types';
import type { Verdict, VerdictRequest } from './logic';
import { styles } from './styles';

export const MatchActions = memo(function MatchActions({
  itemNorm,
  store,
  externalKey,
  verdict,
  onVerdict,
}: {
  itemNorm: string;
  store: StoreId;
  externalKey: string;
  verdict: Verdict;
  onVerdict: (request: VerdictRequest) => void;
}) {
  const on = verdict === 'confirmed';
  const send = (next: Verdict) =>
    onVerdict({ itemNorm, store, externalKey, next, prev: verdict });

  return (
    <View style={styles.actions}>
      <Pressable
        style={[styles.action, on && styles.actionOn]}
        onPress={() => send(on ? null : 'confirmed')}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
      >
        <Text style={[styles.actionText, on && styles.actionTextOn]}>{tn.match.confirm}</Text>
      </Pressable>
      <Pressable
        style={styles.action}
        onPress={() => send('rejected')}
        hitSlop={8}
        accessibilityRole="button"
      >
        <Text style={styles.actionText}>{tn.match.reject}</Text>
      </Pressable>
    </View>
  );
});
