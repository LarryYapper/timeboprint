// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildGoogleAuthUrl,
  exchangeCodeForTokens,
  getValidGoogleAccessToken,
  googleApiFetch,
  GoogleAuthError,
} from './googleAuth.ts';
import { createFileStore, type FileStore } from './store.ts';

describe('server/googleAuth', () => {
  let dir: string;
  let store: FileStore;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'timeboprint-gauth-'));
    store = createFileStore(dir);
    await store.saveSecrets({
      googleClientId: 'cid',
      googleClientSecret: 'csec',
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('builds offline consent OAuth URL', () => {
    const u = new URL(buildGoogleAuthUrl({
      clientId: 'cid',
      redirectUri: 'http://localhost:5173/api/auth/google/callback',
      state: 'st1',
    }));
    expect(u.searchParams.get('access_type')).toBe('offline');
    expect(u.searchParams.get('prompt')).toBe('consent');
    expect(u.searchParams.get('state')).toBe('st1');
  });

  it('exchanges code for refresh and access tokens and caches them', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ access_token: 'acc-1', expires_in: 3600, refresh_token: 'ref-1' }),
    } as Response));

    await exchangeCodeForTokens({
      code: 'auth-code',
      clientId: 'cid',
      clientSecret: 'csec',
      redirectUri: 'http://localhost:5173/api/auth/google/callback',
      store,
    });

    const secrets = await store.getSecrets();
    expect(secrets.googleRefreshToken).toBe('ref-1');
    expect(secrets.googleAccessToken).toBe('acc-1');
  });

  it('refreshes expired access token and retries once on HTTP 401', async () => {
    await store.saveSecrets({
      googleRefreshToken: 'ref-1',
      googleAccessToken: 'stale-acc',
      googleTokenExpiry: Date.now() + 600_000,
    });

    const fetchMock = vi.fn()
      // 1st API call returns 401
      .mockResolvedValueOnce({ ok: false, status: 401, json: async () => ({}) } as Response)
      // token refresh succeeds
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'fresh-acc', expires_in: 3600 }),
      } as Response)
      // retried API call succeeds
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ items: [{ id: 'cal1', summary: 'Primary' }] }),
      } as Response);
    vi.stubGlobal('fetch', fetchMock);

    const data = await googleApiFetch<{ items: Array<{ id: string }> }>(
      store,
      'https://www.googleapis.com/calendar/v3/users/me/calendarList',
    );
    expect(data.items[0].id).toBe('cal1');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('clears revoked refresh token on invalid_grant', async () => {
    await store.saveSecrets({
      googleRefreshToken: 'revoked-ref',
      googleAccessToken: 'expired',
      googleTokenExpiry: Date.now() - 10_000,
    });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: 'invalid_grant' }),
    } as Response));

    await expect(getValidGoogleAccessToken(store)).rejects.toBeInstanceOf(GoogleAuthError);
    const secrets = await store.getSecrets();
    expect(secrets.googleRefreshToken).toBeUndefined();
  });
});
