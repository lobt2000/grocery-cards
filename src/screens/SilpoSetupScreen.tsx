import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Button } from '../components/ui/Button';
import { TextField } from '../components/ui/TextField';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { afterStoreSync } from '../sync/receipts';
import { t } from '../i18n/uk';
import {
  completeSilpoLoginFromRedirectUrl,
  loginWithSilpoMcp,
  resetSilpoOAuthClient,
} from '../silpo/mcpAuth';
import { fetchAndStoreSilpoLoyaltyCard, syncSilpoOfflineOrders } from '../silpo/mcpClient';
import { CARD_SOURCE_MANUAL, normalizeCardPayload, secrets } from '../storage/secrets';
import { colors, radius, spacing, textStyles } from '../theme';

async function afterLogin(): Promise<string> {
  // Login already succeeded — a card-lookup failure must not block receipt sync.
  let cardNote: string;
  try {
    cardNote = (await fetchAndStoreSilpoLoyaltyCard()).slice(0, 8);
  } catch (e) {
    cardNote = `— (${e instanceof Error ? e.message : String(e)})`;
  }
  let syncNote = '';
  try {
    const sync = afterStoreSync(await syncSilpoOfflineOrders());
    syncNote = t.silpoSetup.syncOk(sync.inserted);
  } catch (e) {
    syncNote = t.silpoSetup.syncLater(e instanceof Error ? e.message : String(e));
  }
  return t.silpoSetup.afterLogin(cardNote, syncNote);
}

export function SilpoSetupScreen() {
  const { busy, msg, setMsg, run } = useAsyncAction();
  const [manual, setManual] = useState('');
  const [redirectUrl, setRedirectUrl] = useState('');
  const [awaitingPaste, setAwaitingPaste] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [hasCard, setHasCard] = useState(false);
  const [showLoginForm, setShowLoginForm] = useState(false);

  const refreshStatus = useCallback(async () => {
    const token = await secrets.getSilpoAccessToken();
    const card = await secrets.getSilpoCardPayload();
    setLoggedIn(Boolean(token));
    setHasCard(Boolean(card));
    setShowLoginForm(!token);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshStatus();
    }, [refreshStatus]),
  );

  const login = async () => {
    Alert.alert(t.silpoSetup.alertTitle, t.silpoSetup.alertBody, [
      { text: t.silpoSetup.cancel, style: 'cancel' },
      {
        text: t.silpoSetup.openLogin,
        onPress: () => {
          void (async () => {
            setAwaitingPaste(true);
            const ok = await run(async () => {
              await loginWithSilpoMcp();
              setAwaitingPaste(false);
              setMsg(await afterLogin());
              await refreshStatus();
            });
            if (!ok) setAwaitingPaste(true);
          })();
        },
      },
    ]);
  };

  const finishFromUrl = () =>
    run(async () => {
      await completeSilpoLoginFromRedirectUrl(redirectUrl);
      setAwaitingPaste(false);
      setMsg(await afterLogin());
      await refreshStatus();
      Alert.alert(t.stores.silpo, t.silpoSetup.loginDoneAlert);
    });

  const refreshCard = () =>
    run(async () => {
      const card = await fetchAndStoreSilpoLoyaltyCard();
      setMsg(t.silpoSetup.cardRefreshed(card.slice(0, 8)));
      await refreshStatus();
    });

  const syncOnly = () =>
    run(async () => {
      const sync = afterStoreSync(await syncSilpoOfflineOrders());
      setMsg(t.silpoSetup.synced(sync.inserted, sync.note ?? ''));
    });

  const saveManual = async () => {
    const normalized = normalizeCardPayload(manual);
    if (normalized.length < 4) {
      setMsg(t.silpoSetup.manualShort);
      return;
    }
    await secrets.setSilpoCardPayload(normalized);
    await secrets.setSilpoCardSource(CARD_SOURCE_MANUAL);
    await refreshStatus();
    router.back();
  };

  const logout = async () => {
    await resetSilpoOAuthClient();
    await secrets.setSilpoCardPayload(null);
    await secrets.setSilpoCardSource(null);
    setAwaitingPaste(false);
    setMsg(t.silpoSetup.loggedOut);
    await refreshStatus();
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>{t.silpoSetup.title}</Text>

      {loggedIn ? (
        <View style={styles.statusBox}>
          <Text style={styles.statusOk}>{t.silpoSetup.alreadyIn}</Text>
          <Text style={styles.statusDetail}>
            {hasCard ? t.silpoSetup.cardCached : t.silpoSetup.cardMissing}
          </Text>
          <Button label={t.silpoSetup.refreshCard} color={colors.silpo} busy={busy} onPress={refreshCard} />
          <Button
            variant="secondary"
            label={t.silpoSetup.syncReceipts}
            disabled={busy}
            onPress={syncOnly}
          />
          <Button
            variant="link"
            label={showLoginForm ? t.silpoSetup.hideRelogin : t.silpoSetup.showRelogin}
            onPress={() => setShowLoginForm((v) => !v)}
          />
          <Button
            variant="link"
            label={t.silpoSetup.logout}
            onPress={logout}
            style={styles.clear}
            textStyle={styles.clearText}
          />
        </View>
      ) : (
        <Text style={styles.sub}>{t.silpoSetup.notLogged}</Text>
      )}

      {showLoginForm ? (
        <>
          <Button label={t.silpoSetup.login} color={colors.silpo} busy={busy} onPress={login} />

          <View style={[styles.pasteBox, awaitingPaste && styles.pasteBoxActive]}>
            <Text style={styles.pasteTitle}>{t.silpoSetup.pasteTitle}</Text>
            <Text style={styles.or}>{t.silpoSetup.pasteHint}</Text>
            <TextField
              style={styles.input}
              value={redirectUrl}
              onChangeText={setRedirectUrl}
              placeholder={t.silpoSetup.pastePlaceholder}
              autoCapitalize="none"
              autoCorrect={false}
              multiline
            />
            <Button
              variant="secondary"
              label={t.silpoSetup.finishUrl}
              busy={busy}
              onPress={finishFromUrl}
              style={styles.btnFilled}
            />
          </View>
        </>
      ) : null}

      <Text style={styles.or}>{t.silpoSetup.manualTitle}</Text>
      <TextField
        style={styles.input}
        value={manual}
        onChangeText={setManual}
        placeholder={t.silpoSetup.manualPlaceholder}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Button variant="secondary" label={t.silpoSetup.saveManual} onPress={saveManual} />

      {msg ? <Text style={styles.msg}>{msg}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.xl, paddingBottom: 40 },
  title: { ...textStyles.screenTitle, marginBottom: spacing.sm },
  sub: { color: colors.muted, marginBottom: spacing.lg, lineHeight: 20 },
  statusBox: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.ok,
    padding: 14,
    marginBottom: spacing.lg,
  },
  statusOk: { color: colors.ok, fontWeight: '800', fontSize: 16, marginBottom: spacing.xs },
  statusDetail: { color: colors.muted, marginBottom: spacing.md, lineHeight: 18 },
  btnFilled: {
    backgroundColor: colors.surfaceAlt,
    borderWidth: 0,
    paddingVertical: 14,
    marginBottom: 0,
  },
  pasteBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: 18,
    backgroundColor: colors.surface,
  },
  pasteBoxActive: { borderColor: colors.silpo },
  pasteTitle: { color: colors.text, fontWeight: '700', marginBottom: 6 },
  or: { color: colors.muted, marginBottom: spacing.sm, fontSize: 12, lineHeight: 18 },
  input: { backgroundColor: colors.bg, marginBottom: 10, minHeight: 48 },
  clear: { marginBottom: spacing.xs },
  clearText: { color: colors.muted, fontWeight: '400' },
  msg: { color: colors.warn, marginTop: spacing.sm, lineHeight: 18 },
});
