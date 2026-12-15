import * as SecureStore from 'expo-secure-store';

const KEYS = {
  silpoCardPayload: 'silpo_card_payload',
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

async function get(key: string): Promise<string | null> {
  return SecureStore.getItemAsync(key);
}

async function set(key: string, value: string | null): Promise<void> {
  if (value == null || value === '') {
    await SecureStore.deleteItemAsync(key);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export const secrets = {
  getSilpoCardPayload: () => get(KEYS.silpoCardPayload),
  setSilpoCardPayload: (v: string | null) => set(KEYS.silpoCardPayload, v),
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

export function normalizeCardPayload(raw: string): string {
  return raw.replace(/\s+/g, '').trim();
}
