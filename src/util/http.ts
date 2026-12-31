/**
 * Auth/HTTP helpers shared by the Silpo and ATB clients.
 * Must stay free of expo / react-native imports so it can be unit tested in Node.
 */
import { fetchWithTimeout } from './fetchTimeout';

/** Refresh this long before the token actually expires. */
export const EXPIRY_SKEW_MS = 60_000;

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body = '',
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export function isAuthError(e: unknown): e is AuthError {
  return e instanceof AuthError;
}

/** Epoch ms from an OAuth `expires_in` (seconds). Null when absent or nonsense. */
export function expiresAtFrom(expiresInSec: unknown, now = Date.now()): number | null {
  const seconds = Number(expiresInSec);
  return Number.isFinite(seconds) && seconds > 0 ? now + seconds * 1000 : null;
}

/** Epoch ms from a JWT `exp` claim. Null for opaque tokens. No signature check. */
export function jwtExpiresAt(token: string | null | undefined): number | null {
  const payload = token?.split('.')[1];
  if (!payload) return null;
  try {
    const b64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='));
    const exp = Number((JSON.parse(json) as { exp?: unknown }).exp);
    return Number.isFinite(exp) && exp > 0 ? exp * 1000 : null;
  } catch {
    return null;
  }
}

/** Unknown expiry counts as "not expiring" — the 401 retry covers that case. */
export function isExpiring(
  expiresAt: number | null,
  now = Date.now(),
  skewMs = EXPIRY_SKEW_MS,
): boolean {
  return expiresAt != null && expiresAt - now <= skewMs;
}

/** Concurrent callers share one in-flight promise; the next call after it settles starts anew. */
export function singleFlight<T>(fn: () => Promise<T>): () => Promise<T> {
  let inFlight: Promise<T> | null = null;
  return () => {
    inFlight ??= (async () => fn())().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };
}

export type TokenState = {
  bearer: string | null;
  refreshToken: string | null;
  expiresAt: number | null;
};

export type TokenSession = {
  /** Current bearer, refreshed first when close to expiry. Null = not logged in. */
  getToken: () => Promise<string | null>;
  /** Call after a 401 on `rejected`. Returns the bearer to use now (may be unchanged or null). */
  forceRefresh: (rejected: string) => Promise<string | null>;
};

export function createTokenSession<T>(deps: {
  read: () => Promise<TokenState>;
  request: (refreshToken: string) => Promise<T>;
  save: (tokens: T) => Promise<void>;
  clear: () => Promise<void>;
  /** Asked only when the refresh request was answered with 400/401. */
  shouldClear?: (error: HttpError, state: TokenState) => boolean;
}): TokenSession {
  const refresh = singleFlight(async () => {
    const state = await deps.read();
    const used = state.refreshToken;
    if (!used) return;
    // Logout or a new login while the request was in flight must win.
    const unchanged = async () => (await deps.read()).refreshToken === used;
    try {
      const tokens = await deps.request(used);
      if (await unchanged()) await deps.save(tokens);
    } catch (e) {
      const rejected = e instanceof HttpError && (e.status === 400 || e.status === 401);
      if (rejected && (deps.shouldClear?.(e, state) ?? true) && (await unchanged())) {
        await deps.clear();
      }
      // Otherwise (offline, 5xx) keep the current tokens and try again later.
    }
  });

  return {
    async getToken() {
      const state = await deps.read();
      if (!state.bearer || !state.refreshToken || !isExpiring(state.expiresAt)) return state.bearer;
      await refresh();
      return (await deps.read()).bearer;
    },
    async forceRefresh(rejected) {
      const current = (await deps.read()).bearer;
      if (current && current !== rejected) return current;
      await refresh();
      return (await deps.read()).bearer;
    },
  };
}

/** fetch with timeout + bearer; on 401 forces one token refresh and retries once. */
export async function fetchWithAuth(
  session: TokenSession,
  input: string,
  init: RequestInit,
  opts: { service: string; timeoutMs?: number },
): Promise<Response> {
  const token = await session.getToken();
  if (!token) throw new AuthError(`${opts.service}: немає входу`);

  const send = (bearer: string) =>
    fetchWithTimeout(
      input,
      {
        ...init,
        headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${bearer}` },
      },
      opts.timeoutMs,
    );

  let res = await send(token);
  if (res.status === 401) {
    const next = await session.forceRefresh(token);
    if (next && next !== token) res = await send(next);
    if (res.status === 401) throw new AuthError(`${opts.service}: сесія завершилась — увійдіть знову`);
  }
  return res;
}

export function formBody(data: Record<string, string>): string {
  return Object.entries(data)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

export type OAuthTokenJson = {
  access_token?: string;
  id_token?: string;
  refresh_token?: string;
  expires_in?: number | string;
};

/** POST an x-www-form-urlencoded token request. Non-2xx throws HttpError. */
export async function postTokenForm(
  url: string,
  params: Record<string, string>,
  headers: Record<string, string> = {},
  timeoutMs = 15_000,
): Promise<OAuthTokenJson> {
  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        ...headers,
      },
      body: formBody(params),
    },
    timeoutMs,
  );
  const text = await res.text();
  if (!res.ok) {
    throw new HttpError(`Сервер входу відповів помилкою ${res.status}`, res.status, text.slice(0, 300));
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  if (!json || typeof json !== 'object') {
    throw new HttpError('Незрозуміла відповідь сервера входу', res.status, text.slice(0, 300));
  }
  return json as OAuthTokenJson;
}

/** Tracks whether any request of a multi-request sync got through. */
export function createAttemptTracker() {
  let succeeded = 0;
  const errors: string[] = [];
  let authError: AuthError | null = null;
  return {
    ok() {
      succeeded += 1;
    },
    fail(label: string, e: unknown): string {
      const line = `${label}: ${e instanceof Error ? e.message : String(e)}`;
      errors.push(line);
      if (isAuthError(e)) authError = e;
      return line;
    },
    /** Throws when every request failed; an auth error keeps its type. */
    assertAnySucceeded(): void {
      if (succeeded > 0 || !errors.length) return;
      if (authError) throw authError;
      throw new Error(errors.join(' | '));
    },
  };
}
