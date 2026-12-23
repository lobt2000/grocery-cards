import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { probeAtbCatalog } from '../atb/catalog';
import { countReceipts, getSyncState } from '../db/database';
import { t } from '../i18n/uk';
import { getDiagnostics } from '../sync/diagnostics';
import { secrets } from '../storage/secrets';
import { colors, spacing, textStyles } from '../theme';

export function StatusScreen() {
  const [lines, setLines] = useState<string[]>([]);
  const [diags, setDiags] = useState<string[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const silpoCard = await secrets.getSilpoCardPayload();
        const silpoToken = await secrets.getSilpoAccessToken();
        const atb = await secrets.getAtbCardPayload();
        const atbPhone = await secrets.getAtbPhone();
        const atbId = await secrets.getAtbIdToken();
        const silpoSync = await getSyncState('silpo');
        const atbSync = await getSyncState('atb');
        // Network probe — never let it block or break the rest of the status page.
        const atbCatalog = await probeAtbCatalog().catch((e: unknown) => ({
          ok: false,
          detail: e instanceof Error ? e.message : String(e),
        }));
        const silpoCount = await countReceipts('silpo');
        const atbCount = await countReceipts('atb');
        if (!active) return;
        setLines([
          t.status.silpoCard(Boolean(silpoCard)),
          t.status.silpoLogin(Boolean(silpoToken)),
          t.status.silpoReceipts(silpoCount),
          t.status.silpoLastOk(silpoSync?.last_ok_at ?? '—'),
          t.status.silpoLastErr(silpoSync?.last_error ?? '—'),
          t.status.atbPhone(atbPhone ?? '—'),
          t.status.atbLogin(Boolean(atbId)),
          t.status.atbCode(Boolean(atb)),
          t.status.atbReceipts(atbCount),
          t.status.atbLastOk(atbSync?.last_ok_at ?? '—'),
          t.status.atbLastErr(atbSync?.last_error ?? '—'),
          t.status.atbCatalog(atbCatalog.ok, atbCatalog.detail),
        ]);
        const d = await getDiagnostics();
        if (!active) return;
        setDiags(d.map((x) => `[${x.store}] ${x.at.slice(11, 19)} ${x.summary}`));
      })().catch((e) => {
        if (active) setDiags([e instanceof Error ? e.message : String(e)]);
      });
      return () => {
        active = false;
      };
    }, []),
  );

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.title}>{t.status.title}</Text>
      {lines.map((line) => (
        <Text key={line} style={styles.line}>
          {line}
        </Text>
      ))}
      <Text style={styles.subTitle}>{t.status.diagnostics}</Text>
      {diags.length === 0 ? (
        <Text style={styles.line}>{t.status.noDiagnostics}</Text>
      ) : (
        diags.map((line, i) => (
          <Text key={`${i}-${line}`} style={styles.diag}>
            {line}
          </Text>
        ))
      )}
      <View style={{ height: spacing.xxl }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl, paddingBottom: 40 },
  title: { ...textStyles.screenTitle, marginBottom: spacing.lg },
  subTitle: { color: colors.text, fontSize: 16, fontWeight: '700', marginTop: 18, marginBottom: spacing.sm },
  line: { color: colors.muted, marginBottom: 10, lineHeight: 20 },
  diag: { color: colors.warn, marginBottom: 10, lineHeight: 18, fontSize: 12 },
});
