import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { parseAtbTillCode } from '../atb/tillCode';

const KEYS = {
  silpoCardPayload: 'silpo_card_payload',
  /** ms epoch of the last Silpo code write (offline badge). */
  silpoCardUpdatedAt: 'silpo_card_updated_at',
  /** 'manual' or CARD_SOURCE_API; absent = saved by the pre-v2 picker (may be an internal id). */
  silpoCardSource: 'silpo_card_source',
  silpoAccessToken: 'silpo_access_token',
  silpoRefreshToken: 'silpo_refresh_token',
  silpoClientId: 'silpo_mcp_client_id',
  silpoClientSecret: 'silpo_mcp_client_secret',
  atbCardPayload: 'atb_card_payload',
  /** ms epoch of the last ATB code write. */
  atbCardUpdatedAt: 'atb_card_updated_at',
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

const cardListeners = new Set<() => void>();

/** Called after every Silpo/ATB card-code write (incl. clearing). Returns unsubscribe. */
export function onCardPayloadChange(cb: () => void): () => void {
  cardListeners.add(cb);
  return () => {
    cardListeners.delete(cb);
  };
}

function notifyCardChange(): void {
  for (const cb of cardListeners) {
    try {
      cb();
    } catch {
      // a listener must never break a code write
    }
  }
}

async function setSilpoCardPayload(v: string | null): Promise<void> {
  await set(KEYS.silpoCardPayload, v);
  await set(KEYS.silpoCardUpdatedAt, v == null || v === '' ? null : String(Date.now()));
  notifyCardChange();
}

async function setAtbCardPayload(v: string | null): Promise<void> {
  await set(KEYS.atbCardPayload, v);
  await set(KEYS.atbCardUpdatedAt, v == null || v === '' ? null : String(Date.now()));
  notifyCardChange();
}

async function getTimestamp(key: string): Promise<number | null> {
  const raw = await get(key);
  const n = raw == null ? NaN : Number(raw);
  return Number.isFinite(n) ? n : null;
}

const getAtbCardUpdatedAt = () => getTimestamp(KEYS.atbCardUpdatedAt);
const getSilpoCardUpdatedAt = () => getTimestamp(KEYS.silpoCardUpdatedAt);

export const secrets = {
  getSilpoCardPayload: () => get(KEYS.silpoCardPayload),
  setSilpoCardPayload,
  getSilpoCardUpdatedAt,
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
  /** Only a real till code: older versions saved the wallet PIN here, which tills reject. */
  getAtbCardPayload: async () => parseAtbTillCode(await get(KEYS.atbCardPayload))?.code ?? null,
  setAtbCardPayload,
  getAtbCardUpdatedAt,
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
