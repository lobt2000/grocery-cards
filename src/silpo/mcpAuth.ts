import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { secrets } from '../storage/secrets';
import { fetchWithTimeout } from '../util/fetchTimeout';
import {
  createTokenSession,
  HttpError,
  expiresAtFrom,
  postTokenForm,
  type OAuthTokenJson,
} from '../util/http';
import { clearSilpoContextCache } from './context';

WebBrowser.maybeCompleteAuthSession();

const MCP_ISSUER = 'https://mcp.silpo.ua';
const REGISTER_URL = `${MCP_ISSUER}/register`;
const AUTHORIZE_URL = `${MCP_ISSUER}/authorize`;
const TOKEN_URL = `${MCP_ISSUER}/token`;

const PKCE_VERIFIER_KEY = 'silpo_pkce_verifier';
const EXPIRES_AT_KEY = 'silpo_token_expires_at';

/**
 * Silpo MCP DCR rejects custom schemes (`grocerycards://`, `exp://`).
 * Allowed: https, or http on loopback (127.0.0.1 / localhost).
 * Expo WebBrowser auth session can capture the Custom Tabs redirect to loopback.
 */
export function getRedirectUri(): string {
  return 'http://127.0.0.1/silpo-oauth';
}

const REDIRECT_URIS = [
  'http://127.0.0.1/silpo-oauth',
  'http://localhost/silpo-oauth',
  'http://127.0.0.1',
  'http://localhost',
];

async function ensureClient(): Promise<{ clientId: string; clientSecret?: string }> {
  const existingId = await secrets.getSilpoClientId();
  if (existingId) {
    const secret = (await secrets.getSilpoClientSecret()) ?? undefined;
    return { clientId: existingId, clientSecret: secret };
  }

  const res = await fetchWithTimeout(REGISTER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_name: 'grocery-cards-personal',
      redirect_uris: REDIRECT_URIS,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      application_type: 'native',
    }),
  }, 15_000);

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Сільпо не дозволило вхід (${res.status}): ${body.slice(0, 300)}`);
  }

  const json = (await res.json()) as {
    client_id: string;
    client_secret?: string;
  };
  await secrets.setSilpoClientId(json.client_id);
  if (json.client_secret) await secrets.setSilpoClientSecret(json.client_secret);
  return { clientId: json.client_id, clientSecret: json.client_secret };
}

/** Drop cached OAuth client so the next login re-registers with current redirect URIs. */
export async function resetSilpoOAuthClient(): Promise<void> {
  await secrets.setSilpoClientId(null);
  await secrets.setSilpoClientSecret(null);
  await secrets.setSilpoAccessToken(null);
  await secrets.setSilpoRefreshToken(null);
  await secrets.setRaw(EXPIRES_AT_KEY, null);
  await secrets.setRaw(PKCE_VERIFIER_KEY, null);
  clearSilpoContextCache();
}

function extractCodeFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url.replace(/^intent:\/\//, 'http://'));
    return parsed.searchParams.get('code');
  } catch {
    const match = url.match(/[?&#]code=([^&]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  }
}

/**
 * Silpo no longer knows our registered client: forget it, or every later login would reuse the dead
 * id. The next login registers a new one.
 */
async function forgetRejectedClient(e: unknown): Promise<void> {
  if (!(e instanceof HttpError) || !e.body.includes('invalid_client')) return;
  await secrets.setSilpoClientId(null);
  await secrets.setSilpoClientSecret(null);
}

/** Same client authentication as expo-auth-session: Basic when there is a secret. */
async function requestToken(
  params: Record<string, string>,
  clientId: string,
  clientSecret: string | undefined,
): Promise<OAuthTokenJson> {
  try {
    return await (clientSecret
      ? postTokenForm(TOKEN_URL, params, {
          Authorization: `Basic ${btoa(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`)}`,
        })
      : postTokenForm(TOKEN_URL, { ...params, client_id: clientId }));
  } catch (e) {
    await forgetRejectedClient(e);
    throw e;
  }
}

function exchangeCode(
  code: string,
  clientId: string,
  clientSecret: string | undefined,
  redirectUri: string,
  codeVerifier: string | undefined,
): Promise<OAuthTokenJson> {
  return requestToken(
    {
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
    },
    clientId,
    clientSecret,
  );
}

async function storeExpiry(expiresIn: unknown): Promise<void> {
  const at = expiresAtFrom(expiresIn);
  await secrets.setRaw(EXPIRES_AT_KEY, at == null ? null : String(at));
}

async function persistTokens(tokens: OAuthTokenJson): Promise<string> {
  if (!tokens.access_token) throw new Error('Сільпо не видало токен входу — спробуйте ще раз');
  await secrets.setSilpoAccessToken(tokens.access_token);
  await secrets.setSilpoRefreshToken(tokens.refresh_token ?? null);
  await storeExpiry(tokens.expires_in);
  await secrets.setRaw(PKCE_VERIFIER_KEY, null);
  clearSilpoContextCache(); // may be a different account
  return tokens.access_token;
}

export const silpoSession = createTokenSession<OAuthTokenJson>({
  async read() {
    const expiresAt = Number(await secrets.getRaw(EXPIRES_AT_KEY));
    return {
      bearer: await secrets.getSilpoAccessToken(),
      refreshToken: await secrets.getSilpoRefreshToken(),
      expiresAt: expiresAt > 0 ? expiresAt : null,
    };
  },
  async request(refreshToken) {
    const clientId = await secrets.getSilpoClientId();
    if (!clientId) throw new Error('Немає даних для входу в Сільпо — увійдіть знову');
    const tokens = await requestToken(
      { grant_type: 'refresh_token', refresh_token: refreshToken },
      clientId,
      (await secrets.getSilpoClientSecret()) ?? undefined,
    );
    if (!tokens.access_token) throw new Error('Сільпо не видало токен входу — спробуйте ще раз');
    return tokens;
  },
  async save(tokens) {
    await secrets.setSilpoAccessToken(tokens.access_token ?? null);
    if (tokens.refresh_token) await secrets.setSilpoRefreshToken(tokens.refresh_token);
    await storeExpiry(tokens.expires_in);
  },
  async clear() {
    await secrets.setSilpoAccessToken(null);
    await secrets.setSilpoRefreshToken(null);
    await secrets.setRaw(EXPIRES_AT_KEY, null);
    clearSilpoContextCache();
  },
});

export async function loginWithSilpoMcp(): Promise<{ accessToken: string }> {
  // Keep existing tokens until a new login succeeds — do not wipe session on open.
  // Only clear the PKCE verifier for this new attempt.
  await secrets.setRaw(PKCE_VERIFIER_KEY, null);
  const { clientId, clientSecret } = await ensureClient();
  const redirectUri = getRedirectUri();

  const discovery: AuthSession.DiscoveryDocument = {
    authorizationEndpoint: AUTHORIZE_URL,
    tokenEndpoint: TOKEN_URL,
  };

  const request = new AuthSession.AuthRequest({
    clientId,
    redirectUri,
    scopes: [],
    usePKCE: true,
    clientSecret,
  });

  await request.makeAuthUrlAsync(discovery);
  if (request.codeVerifier) {
    await secrets.setRaw(PKCE_VERIFIER_KEY, request.codeVerifier);
  }

  const result = await request.promptAsync(discovery, {
    showInRecents: true,
  });

  let code: string | null = null;
  if (result.type === 'success') {
    code = result.params.code ?? (result.url ? extractCodeFromUrl(result.url) : null);
  } else if (result.type === 'error' && result.url) {
    code = extractCodeFromUrl(result.url);
  }

  if (!code) {
    if (result.type === 'dismiss' || result.type === 'cancel') {
      throw new Error('Вікно входу закрито. Якщо ви вже увійшли, вставте скопійоване посилання нижче.');
    }
    throw new Error(
      'Браузер не повернувся в застосунок. Скопіюйте адресу (починається з http://127.0.0.1) і вставте нижче.',
    );
  }

  const tokenResult = await exchangeCode(
    code,
    clientId,
    clientSecret,
    redirectUri,
    request.codeVerifier ?? (await secrets.getRaw(PKCE_VERIFIER_KEY)) ?? undefined,
  );
  const accessToken = await persistTokens(tokenResult);
  return { accessToken };
}

/** Finish login when Custom Tabs does not return — paste http://127.0.0.1/silpo-oauth?code=... */
export async function completeSilpoLoginFromRedirectUrl(redirectUrl: string): Promise<{ accessToken: string }> {
  const code = extractCodeFromUrl(redirectUrl.trim());
  if (!code) throw new Error('У цьому посиланні немає code= — скопіюйте адресу повністю');

  const { clientId, clientSecret } = await ensureClient();
  const codeVerifier = await secrets.getRaw(PKCE_VERIFIER_KEY);
  if (!codeVerifier) {
    throw new Error('Ця спроба входу вже недійсна — натисніть «Увійти через Сільпо» ще раз');
  }

  const tokenResult = await exchangeCode(code, clientId, clientSecret, getRedirectUri(), codeVerifier);
  const accessToken = await persistTokens(tokenResult);
  return { accessToken };
}

export async function getValidAccessToken(): Promise<string | null> {
  return silpoSession.getToken();
}
