import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { tn } from '../../i18n/notify';
import { syncBackgroundRegistration } from '../../notifications/backgroundTask';
import { ensureNotifyPermissions, getNotifyPermissionGranted } from '../../notifications/permissions';
import {
  getNotifySettings,
  setNotifySettings,
  type NotifySettings,
} from '../../notifications/settings';

export type NotifyKey = 'immediate' | 'digest' | 'monthly';

export type NotifyState = {
  settings: NotifySettings | null;
  granted: boolean;
  /** Сховище чи модуль сповіщень не працюють (напр. Expo Go). */
  unavailable: boolean;
  saving: boolean;
  error: string | null;
  toggle: (key: NotifyKey, value: boolean) => void;
};

export function useNotifySettings(): NotifyState {
  const [settings, setSettings] = useState<NotifySettings | null>(null);
  const [granted, setGranted] = useState(false);
  const [unavailable, setUnavailable] = useState(Platform.OS === 'web');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prompting = useRef(false);
  const savingRef = useRef(false);

  const save = useCallback(async (partial: Partial<NotifySettings>) => {
    const next = await setNotifySettings(partial);
    setSettings(next);
    await syncBackgroundRegistration(next);
  }, []);

  /** Один запис за раз: дозвіл → збереження → реєстрація фонової задачі. */
  const run = useCallback(async (job: () => Promise<void>) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await job();
    } catch {
      setError(tn.notify.saveFailed);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, []);

  const askFirstTime = useCallback(() => {
    if (prompting.current) return;
    prompting.current = true;
    Alert.alert(
      tn.notify.firstTitle,
      tn.notify.firstBody,
      [
        {
          text: tn.notify.notNow,
          style: 'cancel',
          onPress: () => void run(() => save({ prompted: true })),
        },
        {
          text: tn.notify.allow,
          onPress: () =>
            void run(async () => {
              const ok = await ensureNotifyPermissions();
              setGranted(ok);
              await save({ prompted: true, immediate: ok, digest: ok });
            }),
        },
      ],
      {
        cancelable: true,
        // Закрили без відповіді — спитаємо при наступному відвідуванні.
        onDismiss: () => {
          prompting.current = false;
        },
      },
    );
  }, [run, save]);

  const load = useCallback(
    async (mayPrompt: boolean) => {
      if (Platform.OS === 'web' || savingRef.current) return;
      try {
        // Порожній запис перевіряє, що сховище доступне, ще до запиту дозволу.
        await setNotifySettings({});
        const current = await getNotifySettings();
        const allowed = await getNotifyPermissionGranted();
        setSettings(current);
        setGranted(allowed);
        setUnavailable(false);
        if (mayPrompt && !current.prompted) askFirstTime();
        else await syncBackgroundRegistration(current);
      } catch {
        setUnavailable(true);
      }
    },
    [askFirstTime],
  );

  useFocusEffect(
    useCallback(() => {
      void load(true);
    }, [load]),
  );

  // Повернення з системних налаштувань не дає нового focus.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load(false);
    });
    return () => sub.remove();
  }, [load]);

  const toggle = useCallback(
    (key: NotifyKey, value: boolean) => {
      void run(async () => {
        if (value) {
          const ok = await ensureNotifyPermissions();
          setGranted(ok);
          if (!ok) {
            await save({ prompted: true });
            return;
          }
        }
        await save({ prompted: true, [key]: value });
      });
    },
    [run, save],
  );

  return { settings, granted, unavailable, saving, error, toggle };
}
