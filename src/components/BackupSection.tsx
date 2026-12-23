import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { exportAndShare, pickAndRestore } from '../backup/run';
import { t } from '../i18n/uk';
import { colors, radius, spacing, textStyles } from '../theme';
import { Button } from './ui/Button';

/** «Резервна копія» on the Cards tab: export to a file / merge one back in. */
export function BackupSection({ onRestored }: { onRestored?: () => void }) {
  const [busy, setBusy] = useState<'export' | 'restore' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const run = async (kind: 'export' | 'restore') => {
    setBusy(kind);
    setMsg(null);
    try {
      if (kind === 'export') {
        await exportAndShare();
      } else {
        const c = await pickAndRestore();
        if (c) {
          setMsg(t.backup.restored(c.receipts, c.items, c.flags + c.links + c.shopping));
          onRestored?.();
        }
      }
    } catch (e) {
      setMsg(t.backup.failed(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.box}>
      <Text style={styles.title}>{t.backup.title}</Text>
      <Text style={styles.hint}>{t.backup.hint}</Text>
      <View style={styles.row}>
        <Button
          label={t.backup.export}
          variant="secondary"
          busy={busy === 'export'}
          disabled={busy != null}
          onPress={() => void run('export')}
          style={styles.button}
        />
        <Button
          label={t.backup.restore}
          variant="secondary"
          busy={busy === 'restore'}
          disabled={busy != null}
          onPress={() => void run('restore')}
          style={styles.button}
        />
      </View>
      {msg ? <Text style={styles.msg}>{msg}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    marginTop: spacing.xl,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  title: { color: colors.text, fontSize: 16, fontWeight: '800' },
  hint: { ...textStyles.caption, marginTop: spacing.xs, marginBottom: spacing.md },
  row: { flexDirection: 'row', gap: spacing.sm },
  button: { flex: 1 },
  msg: { color: colors.info, marginTop: spacing.md, fontSize: 13 },
});
