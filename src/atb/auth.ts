import { secrets } from '../storage/secrets';
import { generatePkce, normalizePhone } from './pkce';

const REGISTER_URL = 'https://mobapp.atbmarket.com/register';
const OIDC_URL = 'https://mobapp.atbmarket.com/auth';
/** Public mobile-app Basic credential documented by community atb-api (fragile). */
const REGISTER_BASIC_AUTH = 'Basic cmVnX3VzZXI6YmFzaWMqODhwYXNzd29yZCFwcm9kOTk=';

const NO_CACHE = {
  'Cache-Control': 'no-cache',
  Pragma: 'no-cache',
  Expires: '0',
} as const;

function formBody(data: Record<string, string>): string {
  return Object.entries(data)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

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
  const res = await fetch(`${REGISTER_URL}/login`, {
    method: 'POST',
    headers: {
      Authorization: REGISTER_BASIC_AUTH,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ phoneNumber: phone }),
  });
  const data = await readJson(res);
  if (!res.ok) {
    const msg =
      data && typeof data === 'object'
        ? String((data as { message?: string }).message ?? JSON.stringify(data).slice(0, 200))
        : String(data).slice(0, 200);
    throw new Error(`ATB OTP request failed (${res.status}): ${msg}`);
  }
  const smsToken =
    data && typeof data === 'object' ? String((data as { token?: string }).token ?? '') : '';
  if (!smsToken) throw new Error('ATB did not return SMS token');

  await secrets.setAtbPhone(phone);
  await secrets.setAtbSmsToken(smsToken);
  return { phone };
}

export async function verifyAtbOtp(otpRaw: string): Promise<void> {
  const phone = await secrets.getAtbPhone();
  const smsToken = await secrets.getAtbSmsToken();
  if (!phone || !smsToken) throw new Error('Request SMS code first');

  const otp = otpRaw.trim();
  if (!/^\d{4,8}$/.test(otp)) throw new Error('Enter the SMS code');

  const { verifier, challenge } = await generatePkce();

  const authUrl = new URL(`${OIDC_URL}/auth`);
  authUrl.searchParams.set('client_id', 'third_mobile');
  authUrl.searchParams.set('scope', 'openid phone');
  authUrl.searchParams.set('prompt', 'login');
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('code_challenge', challenge);

  const rAuth = await fetch(authUrl.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json', ...NO_CACHE },
  });
  const authData = await readJson(rAuth);
  if (!rAuth.ok) {
    throw new Error(`ATB /auth failed (${rAuth.status})`);
  }
  const loginUid =
    authData && typeof authData === 'object'
      ? String(
          (authData as { uid?: string; loginUID?: string }).uid ??
            (authData as { loginUID?: string }).loginUID ??
            '',
        )
      : '';
  if (!loginUid) throw new Error('ATB /auth did not return uid (Cloudflare or API change?)');

  const rInter = await fetch(`${OIDC_URL}/third_mobile/interaction/${loginUid}/login`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      ...NO_CACHE,
    },
    body: formBody({ token: smsToken, otp }),
  });
  const interData = await readJson(rInter);
  if (!rInter.ok) {
    const msg =
      interData && typeof interData === 'object'
        ? String((interData as { message?: string }).message ?? JSON.stringify(interData).slice(0, 180))
        : String(interData).slice(0, 180);
    throw new Error(`ATB OTP verify failed (${rInter.status}): ${msg}`);
  }
  const returnTo =
    interData && typeof interData === 'object'
      ? String((interData as { returnTo?: string }).returnTo ?? '')
      : '';
  if (!returnTo) throw new Error('ATB login missing returnTo');

  const retUrl = returnTo.startsWith('http')
    ? returnTo
    : `${OIDC_URL}/${returnTo.replace(/^\//, '')}`;

  const rCode = await fetch(retUrl, {
    method: 'GET',
    headers: { Accept: 'application/json', ...NO_CACHE },
  });
  const codeData = await readJson(rCode);
  const authCode = extractCode(rCode, codeData);
  if (!authCode) {
    throw new Error(
      `Could not extract OIDC code (status ${rCode.status}). RN may have followed redirects differently — try again.`,
    );
  }

  const rTok = await fetch(`${OIDC_URL}/token`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: formBody({
      code: authCode,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      client_id: 'third_mobile',
    }),
  });
  const tokData = await readJson(rTok);
  if (!rTok.ok || !tokData || typeof tokData !== 'object') {
    throw new Error(`ATB token exchange failed (${rTok.status})`);
  }
  const access = String((tokData as { access_token?: string }).access_token ?? '');
  const idToken = String((tokData as { id_token?: string }).id_token ?? '');
  const refresh = String((tokData as { refresh_token?: string }).refresh_token ?? '');
  if (!access && !idToken) throw new Error('ATB token response missing tokens');

  await secrets.setAtbAccessToken(access || null);
  await secrets.setAtbIdToken(idToken || null);
  await secrets.setAtbRefreshToken(refresh || null);
  await secrets.setAtbSmsToken(null);
}

export async function getAtbBearer(): Promise<string | null> {
  return (await secrets.getAtbIdToken()) || (await secrets.getAtbAccessToken());
}

export async function clearAtbAuth(): Promise<void> {
  await secrets.setAtbAccessToken(null);
  await secrets.setAtbIdToken(null);
  await secrets.setAtbRefreshToken(null);
  await secrets.setAtbSmsToken(null);
  await secrets.setAtbPhone(null);
}
