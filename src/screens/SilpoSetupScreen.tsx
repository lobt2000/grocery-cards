import { useCallback, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Button } from '../components/ui/Button';
import { SetupScreen } from '../components/ui/SetupScreen';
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
import { colors, radius, spacing } from '../theme';
import { confirmAction } from '../util/confirm';

async function afterLogin(): Promise<string> {
  // Login already succeeded — a card-lookup failure must not block receipt sync.
  let cardNote: string;
  try {
    cardNote = t.silpoSetup.cardSaved((await fetchAndStoreSilpoLoyaltyCard()).slice(0, 8));
  } catch (e) {
    cardNote = t.silpoSetup.cardFailed(e instanceof Error ? e.message : String(e));
  }
  let syncNote = '';
  try {
    const sync = afterStoreSync(await syncSilpoOfflineOrders());
    syncNote = sync.offlineFailed
      ? t.silpoSetup.syncedPartly(sync.inserted)
      : t.silpoSetup.syncOk(sync.inserted);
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
      { text: t.common.cancel, style: 'cancel' },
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
      setMsg(sync.offlineFailed ? t.silpoSetup.syncedPartly(sync.inserted) : t.silpoSetup.synced(sync.inserted));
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
    if (router.canGoBack()) router.back();
  };

  const removeCard = async () => {
    await secrets.setSilpoCardPayload(null);
    await secrets.setSilpoCardSource(null);
  };

  const logout = () =>
    confirmAction(t.silpoSetup.logoutTitle, t.silpoSetup.logoutBody, t.silpoSetup.logoutAction, () => {
      void run(async () => {
        await resetSilpoOAuthClient();
        await removeCard();
        setAwaitingPaste(false);
        setMsg(t.silpoSetup.loggedOut);
        await refreshStatus();
      });
    });

  /** A card typed by hand, or left after the login expired: «Вийти» is not on screen then. */
  const clearCard = () =>
    confirmAction(t.silpoSetup.clearCardTitle, t.silpoSetup.clearCardBody, t.silpoSetup.clearCardAction, () => {
      void run(async () => {
        await removeCard();
        setMsg(t.silpoSetup.cardCleared);
        await refreshStatus();
      });
    });

  return (
    <SetupScreen msg={msg}>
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
            disabled={busy}
            onPress={logout}
            textStyle={styles.clearText}
          />
        </View>
      ) : (
        <Text style={styles.sub}>{t.silpoSetup.notLogged}</Text>
      )}
      {!loggedIn && hasCard ? (
        <Button
          variant="link"
          label={t.silpoSetup.clearCard}
          disabled={busy}
          onPress={clearCard}
          textStyle={styles.clearText}
        />
      ) : null}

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

    </SetupScreen>
  );
}

const styles = StyleSheet.create({
  sub: { color: colors.muted, marginBottom: spacing.lg, lineHeight: 20 },
  statusBox: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.success,
    padding: 14,
    marginBottom: spacing.lg,
  },
  statusOk: { color: colors.success, fontWeight: '800', fontSize: 16, marginBottom: spacing.xs },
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
  clearText: { color: colors.muted, fontWeight: '400' },
});
