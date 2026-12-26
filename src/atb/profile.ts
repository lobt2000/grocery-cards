import { secrets } from '../storage/secrets';
import { atbFetch, getAtbBearer } from './auth';

const USER_PROFILE_URL = 'https://clientstorage.atbmarket.com/UserInfo';
const WALLET_URL = 'https://wallet-prod.pc-service.ua';

function pickLoyaltyPayload(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const o = data as Record<string, unknown>;
  const candidates = [
    o.barcode,
    o.barCode,
    o.cardBarcode,
    o.cardNumber,
    o.card_number,
    o.loyaltyCard,
    o.loyaltyCode,
    o.qr,
    o.qrCode,
    o.dataMatrix,
    o.datamatrix,
    // Not clientCode / customerCode / memberId: internal ids, a till can't read them.
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length >= 4) return c.trim();
    if (typeof c === 'number') return String(c);
  }
  for (const value of Object.values(o)) {
    if (value && typeof value === 'object') {
      const nested = pickLoyaltyPayload(value);
      if (nested) return nested;
    }
  }
  return null;
}

/**
 * Official till QR comes from wallet-prod pin API (rotating barcode).
 * If it fails the saved code stays; UserInfo card fields are used only when nothing is saved.
 * `fresh` is true only for a code the wallet has just returned.
 */
export async function fetchAtbLoyaltyCodeWithFreshness(): Promise<{
  code: string | null;
  fresh: boolean;
}> {
  if (!(await getAtbBearer())) return { code: null, fresh: false };
  try {
    const res = await atbFetch(
      `${WALLET_URL}/api/v1/Client/pin`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json, text/plain, */*',
          'User-Agent': 'okhttp/4.9.2',
        },
      },
      10_000,
    );
    const text = await res.text();
    let data: unknown = text;
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      // keep
    }
    if (res.ok && data && typeof data === 'object') {
      const result = (data as { result?: Record<string, unknown> }).result ?? (data as Record<string, unknown>);
      const barcode = result?.barcode ?? result?.barCode ?? result?.code;
      const value =
        typeof barcode === 'string' || typeof barcode === 'number' ? String(barcode).trim() : '';
      if (value.length >= 4) {
        await secrets.setAtbCardPayload(value);
        return { code: value, fresh: true };
      }
    }
  } catch {
    // fall through
  }

  const saved = await secrets.getAtbCardPayload();
  if (saved) return { code: saved, fresh: false };

  try {
    const res = await atbFetch(
      USER_PROFILE_URL,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      8_000,
    );
    const text = await res.text();
    let data: unknown = text;
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      // keep
    }
    if (res.ok) {
      const payload = pickLoyaltyPayload(data);
      if (payload) {
        await secrets.setAtbCardPayload(payload);
        return { code: payload, fresh: false };
      }
    }
  } catch {
    // optional
  }

  return { code: null, fresh: false };
}

/** Same lookup without the freshness flag (may return the cached code). */
export async function fetchAndStoreAtbLoyaltyCode(): Promise<string | null> {
  return (await fetchAtbLoyaltyCodeWithFreshness()).code;
}
