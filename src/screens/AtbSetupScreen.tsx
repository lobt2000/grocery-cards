import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { clearAtbAuth, getAtbBearer, requestAtbOtp, verifyAtbOtp } from '../atb/auth';
import { importAtbTillCode } from '../atb/importTillCode';
import { syncAtbReceipts } from '../atb/receipts';
import { atbValidity, parseAtbTillCode } from '../atb/tillCode';
import { Button } from '../components/ui/Button';
import { SetupScreen } from '../components/ui/SetupScreen';
import { TextField } from '../components/ui/TextField';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { afterStoreSync } from '../sync/receipts';
import { TillCode } from '../components/TillCode';
import { t } from '../i18n/uk';
import { secrets } from '../storage/secrets';
import { openAtbApp } from '../till/officialApps';
import { colors, radius, spacing } from '../theme';
import { confirmAction } from '../util/confirm';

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
    // Local data first: the login check may wait for the network.
    setSavedQr(await secrets.getAtbCardPayload());
    const ph = await secrets.getAtbPhone();
    setSavedPhone(ph);
    const bearer = await getAtbBearer();
    setLoggedIn(Boolean(bearer));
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
      const sync = afterStoreSync(await syncAtbReceipts());
      setMsg(t.atbSetup.receiptsLine(sync.inserted, sync.updated, sync.fetched));
    });

  const showSaved = (code: string) => {
    setSavedQr(code);
    setMsg(t.atbSetup.imported(atbValidity(code, new Date())?.text ?? ''));
  };

  const importImage = () =>
    run(async () => {
      const imported = await importAtbTillCode();
      if (imported) showSaved(imported.code);
    });

  const saveManual = () =>
    run(async () => {
      const parsed = parseAtbTillCode(manual);
      if (!parsed) throw new Error(t.atbSetup.notTillCode);
      await secrets.setAtbCardPayload(parsed.code);
      setManual('');
      showSaved(parsed.code);
    });

  const logout = () =>
    confirmAction(t.atbSetup.logoutTitle, t.atbSetup.logoutBody, t.atbSetup.logoutAction, () => {
      void run(async () => {
        await clearAtbAuth();
        setOtpSent(false);
        setOtp('');
        setMsg(t.atbSetup.loggedOut);
        await refreshStatus();
      });
    });

  const clearCard = () =>
    confirmAction(t.atbSetup.clearTitle, t.atbSetup.clearBody, t.atbSetup.clearAction, () => {
      void run(async () => {
        await secrets.setAtbCardPayload(null);
        setManual('');
        setSavedQr(null);
        setMsg(t.atbSetup.tillCleared);
      });
    });

  return (
    <SetupScreen msg={msg}>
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
            disabled={busy}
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
          <TillCode store="atb" value={savedQr} size={180} />
          <Text style={styles.hint} numberOfLines={2}>
            {atbValidity(savedQr, new Date())?.text}
          </Text>
          <Button
            variant="secondary"
            label={t.atbSetup.openFullscreen}
            onPress={() => router.push({ pathname: '/fullscreen', params: { store: 'atb' } })}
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
      <Button variant="secondary" label={t.atbSetup.openAtb} onPress={() => void openAtbApp()} />
      <Button label={t.atbSetup.pickImage} color={colors.atb} busy={busy} onPress={importImage} />
      <Text style={styles.hint}>{t.atbSetup.pasteLabel}</Text>
      <TextField
        value={manual}
        onChangeText={setManual}
        placeholder={t.atbSetup.tillPlaceholder}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Button variant="secondary" label={t.atbSetup.saveTill} disabled={busy || !manual.trim()} onPress={saveManual} />
      {savedQr ? (
        <Button
          variant="link"
          label={t.atbSetup.clearTill}
          disabled={busy}
          onPress={clearCard}
          textStyle={styles.clearText}
        />
      ) : null}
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
  label: { color: colors.text, fontWeight: '600', marginBottom: 6 },
  hint: { color: colors.muted, fontSize: 12, marginBottom: spacing.sm },
  clearText: { color: colors.muted, fontWeight: '400' },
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
