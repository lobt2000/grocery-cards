import { secrets } from '../storage/secrets';
import { fetchWithTimeout } from '../util/fetchTimeout';
import {
  createTokenSession,
  expiresAtFrom,
  fetchWithAuth,
  formBody,
  jwtExpiresAt,
  postTokenForm,
  type OAuthTokenJson,
} from '../util/http';
import { generatePkce, normalizePhone } from './pkce';

const REGISTER_URL = 'https://mobapp.atbmarket.com/register';
const OIDC_URL = 'https://mobapp.atbmarket.com/auth';
/** Public mobile-app Basic credential documented by community atb-api (fragile). */
const REGISTER_BASIC_AUTH = 'Basic cmVnX3VzZXI6YmFzaWMqODhwYXNzd29yZCFwcm9kOTk=';

const EXPIRES_AT_KEY = 'atb_token_expires_at';
/** Number an SMS was requested for; becomes the account's phone only after the code is accepted. */
const PENDING_PHONE_KEY = 'atb_pending_phone';
const AUTH_TIMEOUT_MS = 15_000;

const NO_CACHE = {
  'Cache-Control': 'no-cache',
  Pragma: 'no-cache',
  Expires: '0',
} as const;

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function extractCode(res: Response, data: unknown): string | null {
  if (data && typeof data === 'object' && 'code' in data && (data as { code?: unknown }).code) {
    return String((data as { code: unknown }).code);
  }
  const url = res.url || '';
  try {
    const code = new URL(url).searchParams.get('code');
    if (code) return code;
  } catch {
    // ignore
  }
  const match = url.match(/[?&#]code=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export async function requestAtbOtp(phoneRaw: string): Promise<{ phone: string }> {
  const phone = normalizePhone(phoneRaw);
  const res = await fetchWithTimeout(`${REGISTER_URL}/login`, {
    method: 'POST',
    headers: {
      Authorization: REGISTER_BASIC_AUTH,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ phoneNumber: phone }),
  }, AUTH_TIMEOUT_MS);
  const data = await readJson(res);
  if (!res.ok) {
    const msg =
      data && typeof data === 'object'
        ? String((data as { message?: string }).message ?? JSON.stringify(data).slice(0, 200))
        : String(data).slice(0, 200);
    throw new Error(`АТБ не надіслав SMS (${res.status}): ${msg}`);
  }
  const smsToken =
    data && typeof data === 'object' ? String((data as { token?: string }).token ?? '') : '';
  if (!smsToken) throw new Error('АТБ не надіслав SMS — спробуйте ще раз');

  await secrets.setRaw(PENDING_PHONE_KEY, phone);
  await secrets.setAtbSmsToken(smsToken);
  return { phone };
}

export async function verifyAtbOtp(otpRaw: string): Promise<void> {
  const phone = (await secrets.getRaw(PENDING_PHONE_KEY)) ?? (await secrets.getAtbPhone());
  const smsToken = await secrets.getAtbSmsToken();
  if (!phone || !smsToken) throw new Error('Спершу надішліть SMS-код');

  const otp = otpRaw.trim();
  if (!/^\d{4,8}$/.test(otp)) throw new Error('Введіть код із SMS');

  const { verifier, challenge } = await generatePkce();

  const authUrl = new URL(`${OIDC_URL}/auth`);
  authUrl.searchParams.set('client_id', 'third_mobile');
  authUrl.searchParams.set('scope', 'openid phone');
  authUrl.searchParams.set('prompt', 'login');
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('code_challenge', challenge);

  const rAuth = await fetchWithTimeout(authUrl.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json', ...NO_CACHE },
  }, AUTH_TIMEOUT_MS);
  const authData = await readJson(rAuth);
  if (!rAuth.ok) {
    throw new Error(`АТБ не почав вхід (${rAuth.status}) — спробуйте пізніше`);
  }
  const loginUid =
    authData && typeof authData === 'object'
      ? String(
          (authData as { uid?: string; loginUID?: string }).uid ??
            (authData as { loginUID?: string }).loginUID ??
            '',
        )
      : '';
  if (!loginUid) throw new Error('АТБ не почав вхід — спробуйте пізніше');

  const rInter = await fetchWithTimeout(`${OIDC_URL}/third_mobile/interaction/${loginUid}/login`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      ...NO_CACHE,
    },
    body: formBody({ token: smsToken, otp }),
  }, AUTH_TIMEOUT_MS);
  const interData = await readJson(rInter);
  if (!rInter.ok) {
    const msg =
      interData && typeof interData === 'object'
        ? String((interData as { message?: string }).message ?? JSON.stringify(interData).slice(0, 180))
        : String(interData).slice(0, 180);
    throw new Error(`АТБ не прийняв код (${rInter.status}): ${msg}`);
  }
  const returnTo =
    interData && typeof interData === 'object'
      ? String((interData as { returnTo?: string }).returnTo ?? '')
      : '';
  if (!returnTo) throw new Error('АТБ не завершив вхід — спробуйте ще раз');

  const retUrl = returnTo.startsWith('http')
    ? returnTo
    : `${OIDC_URL}/${returnTo.replace(/^\//, '')}`;

  const rCode = await fetchWithTimeout(retUrl, {
    method: 'GET',
    headers: { Accept: 'application/json', ...NO_CACHE },
  }, AUTH_TIMEOUT_MS);
  const codeData = await readJson(rCode);
  const authCode = extractCode(rCode, codeData);
  if (!authCode) {
    throw new Error(
      `АТБ не завершив вхід (${rCode.status}) — спробуйте ще раз`,
    );
  }

  const tokens = await postTokenForm(`${OIDC_URL}/token`, {
    code: authCode,
    code_verifier: verifier,
    grant_type: 'authorization_code',
    client_id: 'third_mobile',
  }).catch((e: unknown) => {
    throw new Error(`АТБ не завершив вхід: ${e instanceof Error ? e.message : String(e)}`);
  });
  if (!tokens.access_token && !tokens.id_token) throw new Error('АТБ не видав токен входу — спробуйте ще раз');

  await storeTokens(tokens);
  await secrets.setAtbRefreshToken(tokens.refresh_token || null);
  await secrets.setAtbSmsToken(null);
  await secrets.setAtbPhone(phone);
  await secrets.setRaw(PENDING_PHONE_KEY, null);
}

/** ATB APIs take the id_token; access_token is the fallback. */
async function storeTokens(tokens: OAuthTokenJson): Promise<void> {
  await secrets.setAtbAccessToken(tokens.access_token || null);
  await secrets.setAtbIdToken(tokens.id_token || null);
  const at =
    jwtExpiresAt(tokens.id_token || tokens.access_token) ?? expiresAtFrom(tokens.expires_in);
  await secrets.setRaw(EXPIRES_AT_KEY, at == null ? null : String(at));
}

async function clearTokens(): Promise<void> {
  await secrets.setAtbAccessToken(null);
  await secrets.setAtbIdToken(null);
  await secrets.setAtbRefreshToken(null);
  await secrets.setRaw(EXPIRES_AT_KEY, null);
}

export const atbSession = createTokenSession<OAuthTokenJson>({
  async read() {
    const bearer = (await secrets.getAtbIdToken()) || (await secrets.getAtbAccessToken());
    const stored = Number(await secrets.getRaw(EXPIRES_AT_KEY));
    return {
      bearer,
      refreshToken: await secrets.getAtbRefreshToken(),
      // Sessions created before expiry was stored still carry it inside the JWT.
      expiresAt: stored > 0 ? stored : jwtExpiresAt(bearer),
    };
  },
  // Unverified against the live API: standard OIDC refresh on the login token endpoint.
  async request(refreshToken) {
    const tokens = await postTokenForm(`${OIDC_URL}/token`, {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: 'third_mobile',
    });
    if (!tokens.access_token && !tokens.id_token) throw new Error('ATB refresh returned no tokens');
    return tokens;
  },
  async save(tokens) {
    await storeTokens(tokens);
    if (tokens.refresh_token) await secrets.setAtbRefreshToken(tokens.refresh_token);
  },
  clear: clearTokens,
  // The refresh grant is unverified, so only drop a session that is provably dead.
  shouldClear: (error, state) =>
    error.body.includes('invalid_grant') ||
    (state.expiresAt != null && state.expiresAt <= Date.now()),
});

export async function getAtbBearer(): Promise<string | null> {
  return atbSession.getToken();
}

/** Authorized ATB request: proactive refresh, one retry on 401, AuthError if still rejected. */
export function atbFetch(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  return fetchWithAuth(atbSession, url, init, { service: 'АТБ', timeoutMs });
}

export async function clearAtbAuth(): Promise<void> {
  await clearTokens();
  await secrets.setAtbSmsToken(null);
  await secrets.setAtbPhone(null);
  await secrets.setRaw(PENDING_PHONE_KEY, null);
}
