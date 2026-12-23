import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEYS = {
  silpoCardPayload: 'silpo_card_payload',
  /** 'manual' or CARD_SOURCE_API; absent = saved by the pre-v2 picker (may be an internal id). */
  silpoCardSource: 'silpo_card_source',
  silpoAccessToken: 'silpo_access_token',
  silpoRefreshToken: 'silpo_refresh_token',
  silpoClientId: 'silpo_mcp_client_id',
  silpoClientSecret: 'silpo_mcp_client_secret',
  atbCardPayload: 'atb_card_payload',
  atbPhone: 'atb_phone',
  atbSmsToken: 'atb_sms_token',
  atbAccessToken: 'atb_access_token',
  atbIdToken: 'atb_id_token',
  atbRefreshToken: 'atb_refresh_token',
} as const;

/**
 * Web has no SecureStore (its native module is missing there). Fall back to localStorage so the
 * dev web build runs — NOT secure (readable by any script on the origin); the real app is native.
 */
const webStore: Storage | null =
  Platform.OS === 'web' && typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
const WEB_PREFIX = 'grocery-cards:';

async function get(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return webStore?.getItem(WEB_PREFIX + key) ?? null;
  return SecureStore.getItemAsync(key);
}

/**
 * iOS: background tasks often run while the phone is locked; the default WHEN_UNLOCKED would make
 * token reads throw there. Reads don't filter by accessibility, so only writes need the option.
 */
const STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

async function set(key: string, value: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (value == null || value === '') webStore?.removeItem(WEB_PREFIX + key);
    else webStore?.setItem(WEB_PREFIX + key, value);
    return;
  }
  if (value == null || value === '') {
    await SecureStore.deleteItemAsync(key);
    return;
  }
  await SecureStore.setItemAsync(key, value, STORE_OPTIONS);
}

const ACCESSIBILITY_MIGRATED = 'keychain_after_first_unlock_v1';

/** One-time rewrite of items stored before STORE_OPTIONS so they pick up the new accessibility. */
export async function migrateKeychainAccessibility(extraKeys: string[] = []): Promise<void> {
  if (Platform.OS !== 'ios' || (await get(ACCESSIBILITY_MIGRATED))) return;
  for (const key of [...Object.values(KEYS), ...extraKeys]) {
    const value = await get(key);
    if (value) await set(key, value);
  }
  await set(ACCESSIBILITY_MIGRATED, '1');
}

export const secrets = {
  getSilpoCardPayload: () => get(KEYS.silpoCardPayload),
  setSilpoCardPayload: (v: string | null) => set(KEYS.silpoCardPayload, v),
  getSilpoCardSource: () => get(KEYS.silpoCardSource),
  setSilpoCardSource: (v: string | null) => set(KEYS.silpoCardSource, v),
  getSilpoAccessToken: () => get(KEYS.silpoAccessToken),
  setSilpoAccessToken: (v: string | null) => set(KEYS.silpoAccessToken, v),
  getSilpoRefreshToken: () => get(KEYS.silpoRefreshToken),
  setSilpoRefreshToken: (v: string | null) => set(KEYS.silpoRefreshToken, v),
  getSilpoClientId: () => get(KEYS.silpoClientId),
  setSilpoClientId: (v: string | null) => set(KEYS.silpoClientId, v),
  getSilpoClientSecret: () => get(KEYS.silpoClientSecret),
  setSilpoClientSecret: (v: string | null) => set(KEYS.silpoClientSecret, v),
  getAtbCardPayload: () => get(KEYS.atbCardPayload),
  setAtbCardPayload: (v: string | null) => set(KEYS.atbCardPayload, v),
  getAtbPhone: () => get(KEYS.atbPhone),
  setAtbPhone: (v: string | null) => set(KEYS.atbPhone, v),
  getAtbSmsToken: () => get(KEYS.atbSmsToken),
  setAtbSmsToken: (v: string | null) => set(KEYS.atbSmsToken, v),
  getAtbAccessToken: () => get(KEYS.atbAccessToken),
  setAtbAccessToken: (v: string | null) => set(KEYS.atbAccessToken, v),
  getAtbIdToken: () => get(KEYS.atbIdToken),
  setAtbIdToken: (v: string | null) => set(KEYS.atbIdToken, v),
  getAtbRefreshToken: () => get(KEYS.atbRefreshToken),
  setAtbRefreshToken: (v: string | null) => set(KEYS.atbRefreshToken, v),
  getRaw: (key: string) => get(key),
  setRaw: (key: string, value: string | null) => set(key, value),
};

export const CARD_SOURCE_API = 'api:v2';
export const CARD_SOURCE_MANUAL = 'manual';

export function normalizeCardPayload(raw: string): string {
  return raw.replace(/\s+/g, '').trim();
}
