import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import QRCode from 'react-native-qrcode-svg';
import { clearAtbAuth, getAtbBearer, requestAtbOtp, verifyAtbOtp } from '../atb/auth';
import { fetchAndStoreAtbLoyaltyCode } from '../atb/profile';
import { syncAtbReceipts } from '../atb/receipts';
import { Button } from '../components/ui/Button';
import { TextField } from '../components/ui/TextField';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { afterStoreSync } from '../sync/receipts';
import { t } from '../i18n/uk';
import { normalizeCardPayload, secrets } from '../storage/secrets';
import { colors, radius, spacing, textStyles } from '../theme';

export function AtbSetupScreen() {
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const { busy, msg, setMsg, run } = useAsyncAction();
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

  const sendOtp = () =>
    run(async () => {
      const { phone: normalized } = await requestAtbOtp(phone);
      setPhone(normalized);
      setOtpSent(true);
      setMsg(t.atbSetup.smsSent(normalized));
    });

  const verify = () =>
    run(async () => {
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
        const sync = afterStoreSync(await syncAtbReceipts());
        syncNote += t.atbSetup.syncedReceipts(sync.inserted, sync.updated, sync.fetched);
      } catch (e) {
        syncNote += t.atbSetup.loginOkSync(e instanceof Error ? e.message : String(e));
      }
      setMsg(t.atbSetup.loggedIn(syncNote));
      await refreshStatus();
    });

  const syncOnly = () =>
    run(async () => {
      try {
        const code = await fetchAndStoreAtbLoyaltyCode();
        if (code) setSavedQr(code);
      } catch {
        // optional
      }
      const sync = afterStoreSync(await syncAtbReceipts());
      setMsg(t.atbSetup.receiptsLine(sync.inserted, sync.updated, sync.fetched));
    });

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
          <Button
            variant="secondary"
            label={t.atbSetup.syncReceipts}
            disabled={busy}
            onPress={syncOnly}
          />
          <Button
            variant="link"
            label={showLoginForm ? t.atbSetup.hideRelogin : t.atbSetup.showRelogin}
            onPress={() => setShowLoginForm((v) => !v)}
          />
          <Button
            variant="link"
            label={t.atbSetup.logout}
            onPress={logout}
            textStyle={styles.clearText}
          />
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
          <Button
            variant="secondary"
            label={t.atbSetup.openFullscreen}
            onPress={() => router.push({ pathname: '/fullscreen', params: { store: 'atb', payload: savedQr } })}
          />
        </View>
      ) : null}

      {showLoginForm ? (
        <>
          <Text style={styles.label}>{t.atbSetup.phone}</Text>
          <TextField
            value={phone}
            onChangeText={setPhone}
            placeholder="+380…"
            keyboardType="phone-pad"
            autoCapitalize="none"
          />
          <Button
            label={t.atbSetup.sendSms}
            color={colors.atb}
            busy={busy && !otpSent}
            disabled={busy}
            onPress={sendOtp}
          />

          {otpSent ? (
            <>
              <Text style={styles.label}>{t.atbSetup.smsCode}</Text>
              <TextField
                value={otp}
                onChangeText={setOtp}
                placeholder="123456"
                keyboardType="number-pad"
              />
              <Button label={t.atbSetup.verify} color={colors.atb} busy={busy} onPress={verify} />
            </>
          ) : null}
        </>
      ) : null}

      <Text style={[styles.label, { marginTop: spacing.sm }]}>{t.atbSetup.tillLabel}</Text>
      <Text style={styles.hint}>{t.atbSetup.tillHint}</Text>
      <TextField
        value={manual}
        onChangeText={setManual}
        placeholder={t.atbSetup.tillPlaceholder}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Button variant="secondary" label={t.atbSetup.saveTill} onPress={saveManual} />
      <Button
        variant="link"
        label={t.atbSetup.clearTill}
        onPress={clearCard}
        textStyle={styles.clearText}
      />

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
  clearText: { color: colors.muted, fontWeight: '400' },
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
