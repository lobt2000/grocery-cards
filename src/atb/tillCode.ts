/**
 * The code the АТБ till accepts, exactly as the official app shows it (read off a live code,
 * 2026-12-30): `atb-qr|<base64, 128 bytes>|<unix seconds, ~180 days ahead>|<short suffix>`.
 * Only the official app can make one. The wallet API's PIN (64 hex chars, shown by older versions
 * of this app) is a different thing: the till reads it and rejects it.
 * Pure: no expo / react-native imports.
 */
const TILL_CODE = /^atb-qr\|[A-Za-z0-9+/_-]{40,}={0,2}\|(\d{10})\|[^|\s]+$/;

export type AtbTillCode = { code: string; /** ms epoch */ expiresAt: number };

export function parseAtbTillCode(raw: string | null | undefined): AtbTillCode | null {
  const code = raw?.replace(/\s+/g, '') ?? '';
  const m = TILL_CODE.exec(code);
  return m ? { code, expiresAt: Number(m[1]) * 1000 } : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** «діє до 28.06.2027» / «термін коду минув»; null when it isn't a till code. */
export function atbValidity(raw: string | null | undefined, now: Date): { expired: boolean; text: string } | null {
  const parsed = parseAtbTillCode(raw);
  if (!parsed) return null;
  if (parsed.expiresAt <= now.getTime()) return { expired: true, text: 'термін коду минув' };
  const d = new Date(parsed.expiresAt);
  return { expired: false, text: `діє до ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}` };
}
