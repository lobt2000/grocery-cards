import { Camera } from 'expo-camera';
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

/**
 * Reads the till code off a screenshot of the official АТБ app and saves it. Null when the user
 * closed the picker. The image is decoded on the phone and never leaves it.
 */
export async function importAtbTillCode(): Promise<AtbTillCode | null> {
  const picked = await DocumentPicker.getDocumentAsync({ type: 'image/*', copyToCacheDirectory: true });
  if (picked.canceled || !picked.assets?.length) return null;
  const { uri } = picked.assets[0];
  const found = await Camera.scanFromURLAsync(uri, ['datamatrix']).finally(() => deleteCopy(uri));
  const code = found.map((r) => parseAtbTillCode(r.data)).find((c) => c != null);
  if (!code) throw new Error(found.length ? t.atbSetup.notTillCode : t.atbSetup.noCodeInImage);
  await secrets.setAtbCardPayload(code.code);
  return code;
}
