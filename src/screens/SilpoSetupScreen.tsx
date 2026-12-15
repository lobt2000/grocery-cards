import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { t } from '../i18n/uk';
import type { RootStackParamList } from '../navigation';
import {
  completeSilpoLoginFromRedirectUrl,
  loginWithSilpoMcp,
  resetSilpoOAuthClient,
} from '../silpo/mcpAuth';
import { fetchAndStoreSilpoLoyaltyCard, syncSilpoOfflineOrders } from '../silpo/mcpClient';
import { normalizeCardPayload, secrets } from '../storage/secrets';
import { colors, radius, spacing, textStyles } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SilpoSetup'>;

async function afterLogin(): Promise<string> {
  const card = await fetchAndStoreSilpoLoyaltyCard();
  let syncNote = '';
  try {
    const sync = await syncSilpoOfflineOrders();
    syncNote = t.silpoSetup.syncOk(sync.inserted);
  } catch (e) {
    syncNote = t.silpoSetup.syncLater(e instanceof Error ? e.message : String(e));
  }
  return t.silpoSetup.afterLogin(card.slice(0, 8), syncNote);
}

export function SilpoSetupScreen({ navigation }: Props) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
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
            setBusy(true);
            setMsg(null);
            setAwaitingPaste(true);
            try {
              await loginWithSilpoMcp();
              setAwaitingPaste(false);
              setMsg(await afterLogin());
              await refreshStatus();
            } catch (e) {
              const text = e instanceof Error ? e.message : String(e);
              setMsg(text);
              setAwaitingPaste(true);
            } finally {
              setBusy(false);
            }
          })();
        },
      },
    ]);
  };

  const finishFromUrl = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await completeSilpoLoginFromRedirectUrl(redirectUrl);
      setAwaitingPaste(false);
      setMsg(await afterLogin());
      await refreshStatus();
      Alert.alert(t.stores.silpo, t.silpoSetup.loginDoneAlert);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const refreshCard = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const card = await fetchAndStoreSilpoLoyaltyCard();
      setMsg(t.silpoSetup.cardRefreshed(card.slice(0, 8)));
      await refreshStatus();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const syncOnly = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const sync = await syncSilpoOfflineOrders();
      setMsg(t.silpoSetup.synced(sync.inserted, sync.note ?? ''));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const saveManual = async () => {
    const normalized = normalizeCardPayload(manual);
    if (normalized.length < 4) {
      setMsg(t.silpoSetup.manualShort);
      return;
    }
    await secrets.setSilpoCardPayload(normalized);
    await refreshStatus();
    navigation.goBack();
  };

  const logout = async () => {
    await resetSilpoOAuthClient();
    await secrets.setSilpoCardPayload(null);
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
          <Pressable style={[styles.btn, busy && styles.disabled]} onPress={refreshCard} disabled={busy}>
            {busy ? <ActivityIndicator color="#111" /> : <Text style={styles.btnText}>{t.silpoSetup.refreshCard}</Text>}
          </Pressable>
          <Pressable style={styles.secondary} onPress={syncOnly} disabled={busy}>
            <Text style={styles.secondaryText}>{t.silpoSetup.syncReceipts}</Text>
          </Pressable>
          <Pressable onPress={() => setShowLoginForm((v) => !v)}>
            <Text style={styles.link}>
              {showLoginForm ? t.silpoSetup.hideRelogin : t.silpoSetup.showRelogin}
            </Text>
          </Pressable>
          <Pressable onPress={logout}>
            <Text style={styles.clear}>{t.silpoSetup.logout}</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={styles.sub}>{t.silpoSetup.notLogged}</Text>
      )}

      {showLoginForm ? (
        <>
          <Pressable style={[styles.btn, busy && styles.disabled]} onPress={login} disabled={busy}>
            {busy ? <ActivityIndicator color="#111" /> : <Text style={styles.btnText}>{t.silpoSetup.login}</Text>}
          </Pressable>

          <View style={[styles.pasteBox, awaitingPaste && styles.pasteBoxActive]}>
            <Text style={styles.pasteTitle}>{t.silpoSetup.pasteTitle}</Text>
            <Text style={styles.or}>{t.silpoSetup.pasteHint}</Text>
            <TextInput
              style={styles.input}
              value={redirectUrl}
              onChangeText={setRedirectUrl}
              placeholder={t.silpoSetup.pastePlaceholder}
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              multiline
            />
            <Pressable style={styles.btnSecondary} onPress={finishFromUrl} disabled={busy}>
              {busy ? (
                <ActivityIndicator color={colors.text} />
              ) : (
                <Text style={styles.secondaryText}>{t.silpoSetup.finishUrl}</Text>
              )}
            </Pressable>
          </View>
        </>
      ) : null}

      <Text style={styles.or}>{t.silpoSetup.manualTitle}</Text>
      <TextInput
        style={styles.input}
        value={manual}
        onChangeText={setManual}
        placeholder={t.silpoSetup.manualPlaceholder}
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Pressable style={styles.secondary} onPress={saveManual}>
        <Text style={styles.secondaryText}>{t.silpoSetup.saveManual}</Text>
      </Pressable>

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
  btn: {
    backgroundColor: colors.silpo,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  btnSecondary: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  disabled: { opacity: 0.7 },
  btnText: { color: '#111', fontWeight: '800' },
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
  input: {
    backgroundColor: colors.bg,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 14,
    color: colors.text,
    marginBottom: 10,
    minHeight: 48,
  },
  secondary: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  secondaryText: { color: colors.text, fontWeight: '600' },
  link: { ...textStyles.link, textAlign: 'center', marginBottom: 10 },
  clear: { color: colors.muted, textAlign: 'center', marginBottom: spacing.xs },
  msg: { color: colors.warn, marginTop: spacing.sm, lineHeight: 18 },
});
