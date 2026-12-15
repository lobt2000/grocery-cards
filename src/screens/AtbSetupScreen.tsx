import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import QRCode from 'react-native-qrcode-svg';
import { clearAtbAuth, getAtbBearer, requestAtbOtp, verifyAtbOtp } from '../atb/auth';
import { fetchAndStoreAtbLoyaltyCode } from '../atb/profile';
import { syncAtbReceipts } from '../atb/receipts';
import { t } from '../i18n/uk';
import type { RootStackParamList } from '../navigation';
import { normalizeCardPayload, secrets } from '../storage/secrets';
import { colors, radius, spacing, textStyles } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'AtbSetup'>;

export function AtbSetupScreen({ navigation }: Props) {
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const [savedQr, setSavedQr] = useState<string | null>(null);
  const [loggedIn, setLoggedIn] = useState(false);
  const [savedPhone, setSavedPhone] = useState<string | null>(null);
  const [showLoginForm, setShowLoginForm] = useState(false);

  const refreshStatus = useCallback(async () => {
    const bearer = await getAtbBearer();
    const card = await secrets.getAtbCardPayload();
    const ph = await secrets.getAtbPhone();
    setLoggedIn(Boolean(bearer));
    setSavedQr(card);
    setSavedPhone(ph);
    setShowLoginForm(!bearer);
    if (ph) setPhone((current) => current || ph);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshStatus();
    }, [refreshStatus]),
  );

  const sendOtp = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { phone: normalized } = await requestAtbOtp(phone);
      setPhone(normalized);
      setOtpSent(true);
      setMsg(t.atbSetup.smsSent(normalized));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await verifyAtbOtp(otp);
      let syncNote = '';
      try {
        const code = await fetchAndStoreAtbLoyaltyCode();
        if (code) {
          setSavedQr(code);
          syncNote += t.atbSetup.profileQr;
        }
      } catch {
        // optional
      }
      try {
        const sync = await syncAtbReceipts();
        syncNote += t.atbSetup.syncedReceipts(sync.inserted, sync.updated, sync.fetched);
      } catch (e) {
        syncNote += t.atbSetup.loginOkSync(e instanceof Error ? e.message : String(e));
      }
      setMsg(t.atbSetup.loggedIn(syncNote));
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
      try {
        const code = await fetchAndStoreAtbLoyaltyCode();
        if (code) setSavedQr(code);
      } catch {
        // optional
      }
      const sync = await syncAtbReceipts();
      setMsg(t.atbSetup.receiptsLine(sync.inserted, sync.updated, sync.fetched));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const saveManual = async () => {
    const normalized = normalizeCardPayload(manual);
    if (normalized.length < 4) {
      setMsg(t.atbSetup.tillShort);
      return;
    }
    await secrets.setAtbCardPayload(normalized);
    setSavedQr(normalized);
    setMsg(t.atbSetup.qrSaved);
  };

  const logout = async () => {
    await clearAtbAuth();
    setOtpSent(false);
    setOtp('');
    setMsg(t.atbSetup.loggedOut);
    await refreshStatus();
  };

  const clearCard = async () => {
    await secrets.setAtbCardPayload(null);
    setManual('');
    setSavedQr(null);
    setMsg(t.atbSetup.tillCleared);
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>{t.atbSetup.title}</Text>

      {loggedIn ? (
        <View style={styles.statusBox}>
          <Text style={styles.statusOk}>{t.atbSetup.alreadyIn}</Text>
          <Text style={styles.statusDetail}>
            {savedPhone ? t.atbSetup.phonePrefix(savedPhone) : ''}
            {savedQr ? t.atbSetup.qrReady : t.atbSetup.qrMissing}
          </Text>
          <Pressable style={styles.secondary} onPress={syncOnly} disabled={busy}>
            <Text style={styles.secondaryText}>{t.atbSetup.syncReceipts}</Text>
          </Pressable>
          <Pressable onPress={() => setShowLoginForm((v) => !v)}>
            <Text style={styles.link}>
              {showLoginForm ? t.atbSetup.hideRelogin : t.atbSetup.showRelogin}
            </Text>
          </Pressable>
          <Pressable onPress={logout}>
            <Text style={styles.clear}>{t.atbSetup.logout}</Text>
          </Pressable>
        </View>
      ) : (
        <Text style={styles.sub}>{t.atbSetup.notLogged}</Text>
      )}

      {savedQr ? (
        <View style={styles.qrBox}>
          <Text style={styles.qrLabel}>{t.atbSetup.yourQr}</Text>
          <QRCode value={savedQr} size={180} backgroundColor="#fff" color="#111" />
          <Text style={styles.hint} numberOfLines={2}>
            {savedQr.length > 36 ? `${savedQr.slice(0, 18)}…${savedQr.slice(-12)}` : savedQr}
          </Text>
          <Pressable
            style={styles.secondary}
            onPress={() => navigation.navigate('Fullscreen', { store: 'atb', payload: savedQr })}
          >
            <Text style={styles.secondaryText}>{t.atbSetup.openFullscreen}</Text>
          </Pressable>
        </View>
      ) : null}

      {showLoginForm ? (
        <>
          <Text style={styles.label}>{t.atbSetup.phone}</Text>
          <TextInput
            style={styles.input}
            value={phone}
            onChangeText={setPhone}
            placeholder="+380…"
            placeholderTextColor={colors.muted}
            keyboardType="phone-pad"
            autoCapitalize="none"
          />
          <Pressable style={[styles.btn, busy && styles.disabled]} onPress={sendOtp} disabled={busy}>
            {busy && !otpSent ? (
              <ActivityIndicator color="#111" />
            ) : (
              <Text style={styles.btnText}>{t.atbSetup.sendSms}</Text>
            )}
          </Pressable>

          {otpSent ? (
            <>
              <Text style={styles.label}>{t.atbSetup.smsCode}</Text>
              <TextInput
                style={styles.input}
                value={otp}
                onChangeText={setOtp}
                placeholder="123456"
                placeholderTextColor={colors.muted}
                keyboardType="number-pad"
              />
              <Pressable style={[styles.btn, busy && styles.disabled]} onPress={verify} disabled={busy}>
                {busy ? (
                  <ActivityIndicator color="#111" />
                ) : (
                  <Text style={styles.btnText}>{t.atbSetup.verify}</Text>
                )}
              </Pressable>
            </>
          ) : null}
        </>
      ) : null}

      <Text style={[styles.label, { marginTop: spacing.sm }]}>{t.atbSetup.tillLabel}</Text>
      <Text style={styles.hint}>{t.atbSetup.tillHint}</Text>
      <TextInput
        style={styles.input}
        value={manual}
        onChangeText={setManual}
        placeholder={t.atbSetup.tillPlaceholder}
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Pressable style={styles.secondary} onPress={saveManual}>
        <Text style={styles.secondaryText}>{t.atbSetup.saveTill}</Text>
      </Pressable>
      <Pressable onPress={clearCard}>
        <Text style={styles.clear}>{t.atbSetup.clearTill}</Text>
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
  label: { color: colors.text, fontWeight: '600', marginBottom: 6 },
  hint: { color: colors.muted, fontSize: 12, marginBottom: spacing.sm },
  input: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 14,
    color: colors.text,
    marginBottom: spacing.md,
  },
  btn: {
    backgroundColor: colors.atb,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  disabled: { opacity: 0.7 },
  btnText: { color: '#111', fontWeight: '800' },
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
  clear: { color: colors.muted, textAlign: 'center', marginBottom: 10 },
  msg: { color: colors.warn, marginTop: 10, lineHeight: 18 },
  qrBox: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.atb,
    padding: spacing.lg,
    alignItems: 'center',
    marginBottom: 18,
    gap: 10,
  },
  qrLabel: { color: colors.atb, fontWeight: '800', fontSize: 16 },
});
