import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { secrets } from '../storage/secrets';

WebBrowser.maybeCompleteAuthSession();

const MCP_ISSUER = 'https://mcp.silpo.ua';
const REGISTER_URL = `${MCP_ISSUER}/register`;
const AUTHORIZE_URL = `${MCP_ISSUER}/authorize`;
const TOKEN_URL = `${MCP_ISSUER}/token`;

const PKCE_VERIFIER_KEY = 'silpo_pkce_verifier';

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

  const res = await fetch(REGISTER_URL, {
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
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Silpo MCP register failed (${res.status}): ${body.slice(0, 300)}`);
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
  await secrets.setRaw(PKCE_VERIFIER_KEY, null);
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

async function exchangeCode(
  code: string,
  clientId: string,
  clientSecret: string | undefined,
  redirectUri: string,
  codeVerifier: string | undefined,
): Promise<AuthSession.TokenResponse> {
  const discovery: AuthSession.DiscoveryDocument = {
    authorizationEndpoint: AUTHORIZE_URL,
    tokenEndpoint: TOKEN_URL,
  };

  return AuthSession.exchangeCodeAsync(
    {
      clientId,
      clientSecret,
      code,
      redirectUri,
      extraParams: codeVerifier ? { code_verifier: codeVerifier } : undefined,
    },
    discovery,
  );
}

async function persistTokens(tokenResult: AuthSession.TokenResponse): Promise<string> {
  if (!tokenResult.accessToken) throw new Error('No access token from Silpo MCP');
  await secrets.setSilpoAccessToken(tokenResult.accessToken);
  if (tokenResult.refreshToken) await secrets.setSilpoRefreshToken(tokenResult.refreshToken);
  await secrets.setRaw(PKCE_VERIFIER_KEY, null);
  return tokenResult.accessToken;
}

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
      throw new Error('Login cancelled');
    }
    throw new Error(
      'Browser did not return to the app. Copy the address bar URL (starts with http://127.0.0.1) and paste it below.',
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
  if (!code) throw new Error('No code= in that URL');

  const { clientId, clientSecret } = await ensureClient();
  const codeVerifier = await secrets.getRaw(PKCE_VERIFIER_KEY);
  if (!codeVerifier) {
    throw new Error('Login session expired — tap “Log in with Silpo” again, then paste the URL.');
  }

  const tokenResult = await exchangeCode(code, clientId, clientSecret, getRedirectUri(), codeVerifier);
  const accessToken = await persistTokens(tokenResult);
  return { accessToken };
}

export async function getValidAccessToken(): Promise<string | null> {
  return secrets.getSilpoAccessToken();
}
