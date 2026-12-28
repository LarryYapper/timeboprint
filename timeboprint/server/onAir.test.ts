import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  authenticateOnAir,
  clearOnAirEndpointCache,
  fetchOnAirDay,
  normalizeServerUrl,
  OnAirError,
  resolveOnAirEndpoint,
} from './onAir.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearOnAirEndpointCache();
  vi.restoreAllMocks();
});

describe('onAir server adapter', () => {
  it('normalizes and validates server URLs', () => {
    expect(normalizeServerUrl('http://192.168.1.50:8096///')).toBe('http://192.168.1.50:8096');
    expect(() => normalizeServerUrl('not-a-url')).toThrow(OnAirError);
    expect(() => normalizeServerUrl('ftp://example.com')).toThrow(OnAirError);
  });

  it('authenticates with Jellyfin and verifies /OnAir/Status', async () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ AccessToken: 'tok-123', User: { Id: 'u-1', Name: 'Filip' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ version: '2.6.3.0', tmdbConfigured: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await authenticateOnAir({
      serverUrl: 'http://localhost:8096/',
      username: 'Filip',
      password: 'secret',
    });

    expect(result).toEqual({
      serverUrl: 'http://localhost:8096',
      remoteUrl: '',
      activeUrl: 'http://localhost:8096',
      activeKind: 'local',
      accessToken: 'tok-123',
      userId: 'u-1',
      username: 'Filip',
      pluginVersion: '2.6.3.0',
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(String(mockFetch.mock.calls[0][0])).toBe('http://localhost:8096/Users/AuthenticateByName');
    expect(String(mockFetch.mock.calls[1][0])).toBe('http://localhost:8096/OnAir/Status');
  });

  it('maps /OnAir/Plan/Day episodes and movies sorted by morning/afternoon/evening', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          today: {
            date: '2026-12-28',
            isoWeekday: 1,
            items: [
              {
                kind: 'episode',
                dayPart: 'evening',
                itemId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
                seriesId: '11111111-2222-3333-4444-555555555555',
                title: 'Severance',
                subtitle: 'Hello, Ms. Cobel',
                episodeCode: 'S02E01',
                runtimeMinutes: 52,
                imageItemId: '11111111-2222-3333-4444-555555555555',
                imageTag: 'tag1',
                showMode: 'airing',
              },
              {
                kind: 'episode',
                dayPart: 'morning',
                itemId: 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff',
                seriesId: '22222222-3333-4444-5555-666666666666',
                title: 'Key & Peele',
                runtimeMinutes: 22,
                imageItemId: '22222222-3333-4444-5555-666666666666',
                imageTag: 'tag2',
                showMode: 'library',
              },
              {
                kind: 'movie',
                dayPart: 'evening',
                itemId: '99999999-8888-7777-6666-555555555555',
                title: 'Past Lives',
                runtimeMinutes: 106,
                imageItemId: '99999999-8888-7777-6666-555555555555',
                imageTag: 'mtag',
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const day = await fetchOnAirDay('http://localhost:8096', 'tok-123', '2026-12-28', 60);
    expect(day.date).toBe('2026-12-28');
    expect(day.shows.map((s) => s.name)).toEqual(['Key & Peele', 'Severance']);
    expect(day.shows[1].episodeCode).toBe('S02E01');
    expect(day.shows[1].mode).toBe('airing');
    expect(day.shows[1].posterUrl).toBe(
      '/api/onair/image?itemId=11111111-2222-3333-4444-555555555555&tag=tag1',
    );
    expect(day.movies).toHaveLength(1);
    expect(day.movies[0]).toMatchObject({
      id: 'onair:99999999-8888-7777-6666-555555555555',
      title: 'Past Lives',
      runtimeMin: 106,
      posterUrl: '/api/onair/image?itemId=99999999-8888-7777-6666-555555555555&tag=mtag',
    });
  });

  it('fails over from unreachable Home LAN URL to Remote URL', async () => {
    const mockFetch = vi.fn()
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ServerName: 'Home' }), { status: 200 }));
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const resolved = await resolveOnAirEndpoint(
      { serverUrl: 'http://192.168.1.10:8096', remoteUrl: 'https://jellyfin.example.ts.net' },
      { forceProbe: true },
    );

    expect(resolved).toEqual({
      activeUrl: 'https://jellyfin.example.ts.net',
      kind: 'remote',
    });
    expect(String(mockFetch.mock.calls[0][0])).toBe('http://192.168.1.10:8096/System/Info/Public');
    expect(String(mockFetch.mock.calls[1][0])).toBe('https://jellyfin.example.ts.net/System/Info/Public');
  });
});
