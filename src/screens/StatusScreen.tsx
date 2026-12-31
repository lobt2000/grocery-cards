import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { probeAtbCatalog } from '../atb/catalog';
import { countReceipts, getSyncState } from '../db/database';
import { t } from '../i18n/uk';
import { getDiagnostics } from '../sync/diagnostics';
import { secrets } from '../storage/secrets';
import { colors, spacing } from '../theme';
import { formatDateUk } from '../util/formatDateUk';

const when = (iso: string | null | undefined) => (iso ? formatDateUk(iso) : '—');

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
        const silpoCount = await countReceipts('silpo');
        const atbCount = await countReceipts('atb');
        if (!active) return;
        const local = [
          t.status.silpoCard(Boolean(silpoCard)),
          t.status.silpoLogin(Boolean(silpoToken)),
          t.status.silpoReceipts(silpoCount),
          t.status.silpoLastOk(when(silpoSync?.last_ok_at)),
          t.status.silpoLastErr(silpoSync?.last_error ?? '—'),
          t.status.atbPhone(atbPhone ?? '—'),
          t.status.atbLogin(Boolean(atbId)),
          t.status.atbCode(Boolean(atb)),
          t.status.atbReceipts(atbCount),
          t.status.atbLastOk(when(atbSync?.last_ok_at)),
          t.status.atbLastErr(atbSync?.last_error ?? '—'),
        ];
        setLines([...local, t.status.checking]);
        const d = await getDiagnostics();
        if (!active) return;
        setDiags(d.map((x) => `[${t.stores[x.store]}] ${when(x.at)} · ${x.summary}`));
        // Last: this one asks the network, the rest is already on screen.
        const catalog = await probeAtbCatalog().catch((e: unknown) => ({
          ok: false,
          detail: e instanceof Error ? e.message : String(e),
        }));
        if (active) setLines([...local, t.status.atbCatalog(catalog.ok, catalog.detail)]);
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
  subTitle: { color: colors.text, fontSize: 16, fontWeight: '700', marginTop: 18, marginBottom: spacing.sm },
  line: { color: colors.muted, marginBottom: 10, lineHeight: 20 },
  diag: { color: colors.warn, marginBottom: 10, lineHeight: 18, fontSize: 12 },
});
