import type { FileStore } from './store.ts';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

export class GoogleAuthError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'GoogleAuthError';
    this.status = status;
  }
}

export function buildGoogleAuthUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: opts.state,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  error?: string;
  error_description?: string;
}

export async function exchangeCodeForTokens(opts: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  store: FileStore;
}): Promise<void> {
  const body = new URLSearchParams({
    code: opts.code,
    client_id: opts.clientId,
    client_secret: opts.clientSecret,
    redirect_uri: opts.redirectUri,
    grant_type: 'authorization_code',
  });
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = (await res.json()) as TokenResponse;
  if (!res.ok || !data.access_token) {
    throw new GoogleAuthError(
      data.error_description || data.error || `Google token exchange failed (HTTP ${res.status}).`,
      res.status || 400,
    );
  }
  const existing = await opts.store.getSecrets();
  const refreshToken = data.refresh_token || existing.googleRefreshToken;
  if (!refreshToken) {
    throw new GoogleAuthError(
      'Google did not return a refresh token. Remove app access in your Google Account security settings and connect again.',
      400,
    );
  }
  await opts.store.saveSecrets({
    googleAccessToken: data.access_token,
    googleTokenExpiry: Date.now() + (data.expires_in ?? 3600) * 1000,
    googleRefreshToken: refreshToken,
  });
}

export async function getValidGoogleAccessToken(store: FileStore, forceRefresh = false): Promise<string> {
  const secrets = await store.getSecrets();
  if (!secrets.googleClientId || !secrets.googleClientSecret) {
    throw new GoogleAuthError('Google OAuth Client ID and Client Secret are not configured.', 400);
  }
  if (!secrets.googleRefreshToken) {
    throw new GoogleAuthError('Google Calendar is not connected. Connect your account in Settings.', 401);
  }
  if (!forceRefresh && secrets.googleAccessToken && secrets.googleTokenExpiry && secrets.googleTokenExpiry > Date.now() + 60_000) {
    return secrets.googleAccessToken;
  }

  const body = new URLSearchParams({
    client_id: secrets.googleClientId,
    client_secret: secrets.googleClientSecret,
    refresh_token: secrets.googleRefreshToken,
    grant_type: 'refresh_token',
  });
  let res: Response;
  try {
    res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
  } catch {
    throw new GoogleAuthError('Could not reach Google OAuth server. Check your internet connection.', 503);
  }
  const data = (await res.json()) as TokenResponse;
  if (!res.ok || !data.access_token) {
    if (data.error === 'invalid_grant') {
      await store.saveSecrets({
        googleRefreshToken: '',
        googleAccessToken: '',
        googleTokenExpiry: undefined,
      });
      throw new GoogleAuthError(
        'Google Calendar authorization expired or was revoked. Reconnect Google Calendar in Settings.',
        401,
      );
    }
    throw new GoogleAuthError(
      data.error_description || data.error || `Google token refresh failed (HTTP ${res.status}).`,
      res.status || 401,
    );
  }

  await store.saveSecrets({
    googleAccessToken: data.access_token,
    googleTokenExpiry: Date.now() + (data.expires_in ?? 3600) * 1000,
    ...(data.refresh_token ? { googleRefreshToken: data.refresh_token } : {}),
  });
  return data.access_token;
}

export async function googleApiFetch<T>(store: FileStore, url: string): Promise<T> {
  let token = await getValidGoogleAccessToken(store, false);
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new GoogleAuthError('Could not reach Google Calendar API. Check your internet connection.', 503);
  }

  if (res.status === 401) {
    token = await getValidGoogleAccessToken(store, true);
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  }

  if (!res.ok) {
    let detail = `Google Calendar API error (HTTP ${res.status}).`;
    try {
      const err = (await res.json()) as { error?: { message?: string } };
      if (err.error?.message) detail = err.error.message;
    } catch {
      // keep status fallback
    }
    throw new GoogleAuthError(detail, res.status);
  }
  return (await res.json()) as T;
}
