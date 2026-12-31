import * as IntentLauncher from 'expo-intent-launcher';
import { Linking, Platform } from 'react-native';

const SILPO = 'ua.silpo.android';
const ATB = 'com.atb.atbmarket';

/** FLAG_ACTIVITY_NEW_TASK | FLAG_ACTIVITY_CLEAR_TOP: what the app's own launcher shortcut uses. */
const SHORTCUT_FLAGS = 0x10000000 | 0x04000000;

const openStorePage = (pkg: string) => Linking.openURL(`https://play.google.com/store/apps/details?id=${pkg}`);

async function openApp(pkg: string): Promise<void> {
  try {
    if (Platform.OS !== 'android') throw new Error('android only');
    IntentLauncher.openApplication(pkg);
  } catch {
    await openStorePage(pkg); // not installed
  }
}

/**
 * Opens the official Сільпо app right on its «Власний Рахунок» QR, the code the till accepts. That
 * QR changes on every open and can carry a payment, so it is never copied into this app. Uses the
 * app's launcher shortcut («vr»); if that ever changes, the app's home screen opens instead.
 */
export async function openSilpoQr(): Promise<void> {
  if (Platform.OS === 'android') {
    try {
      await IntentLauncher.startActivityAsync('android.intent.action.RUN', {
        packageName: SILPO,
        className: 'ua.silpo.flutter_app.MainActivity',
        flags: SHORTCUT_FLAGS,
        extra: { 'some unique action key': 'vr' },
      });
      return;
    } catch {
      // fall through to a plain launch
    }
  }
  await openApp(SILPO);
}

export const openAtbApp = (): Promise<void> => openApp(ATB);
