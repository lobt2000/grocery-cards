import { Camera, type BarcodeScanningResult } from 'expo-camera';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { t } from '../i18n/uk';
import { secrets } from '../storage/secrets';
import { parseAtbTillCode, type AtbTillCode } from './tillCode';

/** The picker's cached copy shows a personal code: don't keep it. */
function deleteCopy(uri: string): void {
  try {
    new File(uri).delete();
  } catch {
    // the system clears the cache anyway
  }
}

const SCAN_TIMEOUT_MS = 15_000;

/**
 * Needs the expo-image-loader package: without it expo-camera never settles this promise (seen on a
 * phone, SDK 58). The timeout keeps the screen usable if that ever happens again.
 */
function scan(uri: string): Promise<BarcodeScanningResult[]> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(t.atbSetup.scanFailed)), SCAN_TIMEOUT_MS);
  });
  return Promise.race([Camera.scanFromURLAsync(uri, ['datamatrix']), timeout]).finally(() => clearTimeout(timer));
}

/**
 * Reads the till code off a screenshot of the official АТБ app and saves it. Null when the user
 * closed the picker. The image is decoded on the phone and never leaves it.
 */
export async function importAtbTillCode(): Promise<AtbTillCode | null> {
  const picked = await DocumentPicker.getDocumentAsync({ type: 'image/*', copyToCacheDirectory: true });
  if (picked.canceled || !picked.assets?.length) return null;
  const { uri } = picked.assets[0];
  const found = await scan(uri).finally(() => deleteCopy(uri));
  const code = found.map((r) => parseAtbTillCode(r.data)).find((c) => c != null);
  if (!code) throw new Error(found.length ? t.atbSetup.notTillCode : t.atbSetup.noCodeInImage);
  await secrets.setAtbCardPayload(code.code);
  return code;
}
