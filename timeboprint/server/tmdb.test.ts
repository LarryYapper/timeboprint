import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeAiringWatchDate } from '../shared/date.ts';
import type { TvShowConfig } from '../shared/types.ts';
import {
  clearTmdbCacheForTest,
  fetchTmdbMovieDetails,
  fetchTmdbShowDetails,
  resolveAiringWeekdays,
  resolveAiringWeeklyInfo,
  resolveTvDay,
  searchTmdbMovies,
  searchTmdbTv,
  validatePosterPath,
} from './tmdb.ts';

beforeEach(() => {
  clearTmdbCacheForTest();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('computeAiringWatchDate', () => {
  it('adds airOffsetDays when no preferred weekdays are set', () => {
    // 2026-12-15 is Tuesday -> +1d = 2026-12-16 (Wednesday)
    expect(computeAiringWatchDate('2026-12-15', 1, [])).toBe('2026-12-16');
    // US Sunday air date (2026-12-13) + 1d -> Monday 2026-12-14
    expect(computeAiringWatchDate('2026-12-13', 1, [])).toBe('2026-12-14');
  });

  it('waits for the first preferred weekday on or after available date (weekend queue)', () => {
    // Airs Wednesday 2026-12-16, +1d available Thu 2026-12-17, preferred weekend [6, 7] -> Saturday 2026-12-19
    expect(computeAiringWatchDate('2026-12-16', 1, [6, 7])).toBe('2026-12-19');
    // Does not double-appear on Sunday 2026-12-20 because it matched Saturday
    expect(computeAiringWatchDate('2026-12-16', 1, [6, 7])).not.toBe('2026-12-20');
  });
});

describe('validatePosterPath', () => {
  it('accepts valid TMDB poster paths and rejects traversal / URLs', () => {
    expect(validatePosterPath('/abcDEF_123.jpg')).toBe('/abcDEF_123.jpg');
    expect(validatePosterPath('/poster-1.webp')).toBe('/poster-1.webp');
    expect(validatePosterPath('/../secrets.json')).toBeNull();
    expect(validatePosterPath('https://evil.com/x.jpg')).toBeNull();
    expect(validatePosterPath('abc.jpg')).toBeNull();
  });
});

describe('TMDB client auth & endpoints', () => {
  it('supports both v3 API keys and v4 Bearer tokens', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({
          results: [
            {
              id: 1408,
              name: 'Dr. House',
              original_name: 'House',
              first_air_date: '2004-11-16',
              poster_path: '/3Cz7ySOQJmqiuTdrc6CY0r65yDI.jpg',
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const v3Res = await searchTmdbTv('short_v3_key', 'House', 'cs');
    expect(v3Res).toHaveLength(1);
    expect(v3Res[0].posterUrl).toBe('/api/tmdb/poster?path=%2F3Cz7ySOQJmqiuTdrc6CY0r65yDI.jpg');
    const [url1, init1] = fetchMock.mock.calls[0];
    expect(String(url1)).toContain('api_key=short_v3_key');
    expect((init1?.headers as Record<string, string>).Authorization).toBeUndefined();

    const jwtToken = 'eyJhbGciOiJIUzI1NiJ9.payload.sig';
    await searchTmdbTv(jwtToken, 'House', 'en');
    const [url2, init2] = fetchMock.mock.calls[1];
    expect(String(url2)).not.toContain('api_key=');
    expect((init2?.headers as Record<string, string>).Authorization).toBe(`Bearer ${jwtToken}`);
  });

  it('infers library mode for Ended shows and airing mode for Returning shows', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 1408,
            name: 'House',
            original_name: 'House',
            status: 'Ended',
            episode_run_time: [44],
            poster_path: '/house.jpg',
            translations: {
              translations: [
                { iso_639_1: 'cs', data: { name: 'Dr. House' } },
              ],
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 125910,
            name: 'Abbott Elementary',
            original_name: 'Abbott Elementary',
            status: 'Returning Series',
            episode_run_time: [22],
            poster_path: '/abbott.jpg',
          }),
          { status: 200 },
        ),
      );

    const house = await fetchTmdbShowDetails('v3key', 1408, 'cs');
    expect(house.suggestedMode).toBe('library');
    expect(house.runtimeMin).toBe(44);
    expect(house.nameEn).toBe('House');
    expect(house.nameCs).toBe('Dr. House');
    expect(house.name).toBe('Dr. House');

    const abbott = await fetchTmdbShowDetails('v3key', 125910, 'en');
    expect(abbott.suggestedMode).toBe('airing');
    expect(abbott.runtimeMin).toBe(22);
    expect(abbott.nameEn).toBe('Abbott Elementary');
    expect(abbott.nameCs).toBeUndefined();
  });
});

describe('resolveTvDay', () => {
  it('resolves library shows on matching weekdays, honors EN/CS titleLang & timeOfDay, and handles airing offsets + hiatuses', async () => {
    const shows: TvShowConfig[] = [
      {
        id: 'lib-house',
        tmdbId: 1408,
        name: 'House',
        nameEn: 'House',
        nameCs: 'Dr. House',
        posterPath: '/house.jpg',
        runtimeMin: 44,
        mode: 'library',
        weekdays: [1, 3], // Monday, Wednesday
        airOffsetDays: 1,
        preferredTimeOfDay: 'afternoon',
      },
      {
        id: 'air-graham',
        tmdbId: 1220,
        name: 'The Graham Norton Show',
        posterPath: '/graham.jpg',
        runtimeMin: 45,
        mode: 'airing',
        weekdays: [],
        airOffsetDays: 1,
      },
      {
        id: 'air-abbott',
        tmdbId: 125910,
        name: 'Abbott Elementary',
        posterPath: '/abbott.jpg',
        runtimeMin: 22,
        mode: 'airing',
        weekdays: [6, 7], // Watch on first weekend day after release + 1d
        airOffsetDays: 1,
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input);
      if (u.includes('/3/tv/1220/season/32')) {
        return new Response(
          JSON.stringify({
            season_number: 32,
            episodes: [
              { season_number: 32, episode_number: 10, air_date: '2026-12-18', name: 'Ep 10', runtime: 45 },
            ],
          }),
          { status: 200 },
        );
      }
      if (u.includes('/3/tv/1220')) {
        return new Response(
          JSON.stringify({ id: 1220, seasons: [{ season_number: 32 }] }),
          { status: 200 },
        );
      }
      if (u.includes('/3/tv/125910/season/4')) {
        return new Response(
          JSON.stringify({
            season_number: 4,
            episodes: [
              { season_number: 4, episode_number: 8, air_date: '2026-12-16', name: 'Winter', runtime: 22 },
            ],
          }),
          { status: 200 },
        );
      }
      if (u.includes('/3/tv/125910')) {
        return new Response(
          JSON.stringify({ id: 125910, seasons: [{ season_number: 4 }] }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    // Monday 2026-12-14 -> only Library House (EN vs CS + preferredTimeOfDay)
    const monEn = await resolveTvDay('v3key', '2026-12-14', shows, 'en');
    expect(monEn.items.map((i) => i.name)).toEqual(['House']);
    expect(monEn.items[0].preferredTimeOfDay).toBe('afternoon');

    const monCs = await resolveTvDay('v3key', '2026-12-14', shows, 'cs');
    expect(monCs.items.map((i) => i.name)).toEqual(['Dr. House']);

    // Saturday 2026-12-19 -> Graham Norton (aired Fri 12-18 + 1d = Sat 12-19) AND Abbott Elementary (aired Wed 12-16 + 1d = Thu 12-17 -> waits for Sat 12-19)
    const sat = await resolveTvDay('v3key', '2026-12-19', shows);
    expect(sat.items).toHaveLength(2);
    expect(sat.items[0].name).toBe('The Graham Norton Show');
    expect(sat.items[0].episodeCode).toBe('S32E10');
    expect(sat.items[1].name).toBe('Abbott Elementary');
    expect(sat.items[1].episodeCode).toBe('S04E08');

    // Next Saturday 2026-12-26 (hiatus week, no episodes aired) -> empty
    const hiatusSat = await resolveTvDay('v3key', '2026-12-26', shows);
    expect(hiatusSat.items).toEqual([]);

    // Weekly airing derivation places Graham Norton on Saturday (6) and pinned Abbott on [6, 7]
    const weekly = await resolveAiringWeekdays('v3key', shows, '2026-12-16');
    expect(weekly['air-graham']).toEqual([6]);
    expect(weekly['air-abbott']).toEqual([6, 7]);

    // Active week (2026-12-16 -> week of Dec 14..20): Graham Norton IS airing this week
    const activeInfo = await resolveAiringWeeklyInfo('v3key', shows, '2026-12-16');
    expect(activeInfo.airingInfo['air-graham']?.isAiringThisWeek).toBe(true);

    // Hiatus week (2026-12-23 -> week of Dec 21..27): Graham Norton is NOT airing this week
    const hiatusInfo = await resolveAiringWeeklyInfo('v3key', shows, '2026-12-23');
    expect(hiatusInfo.airingInfo['air-graham']?.isAiringThisWeek).toBe(false);
  });
});

describe('TMDB movie search & details', () => {
  it('searches movies and fetches exact runtime and EN/CS titles', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input);
      if (u.includes('/search/movie')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 438631,
                title: 'Dune',
                original_title: 'Dune',
                release_date: '2021-09-15',
                poster_path: '/dune2021.jpg',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (u.includes('/movie/438631')) {
        return new Response(
          JSON.stringify({
            id: 438631,
            title: 'Duna',
            original_title: 'Dune',
            release_date: '2021-09-15',
            poster_path: '/dune2021.jpg',
            runtime: 155,
            translations: {
              translations: [
                { iso_639_1: 'en', data: { title: 'Dune' } },
                { iso_639_1: 'cs', data: { title: 'Duna' } },
              ],
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const list = await searchTmdbMovies('v3key', 'Dune', 'en');
    expect(list).toHaveLength(1);
    expect(list[0].tmdbId).toBe(438631);
    expect(list[0].releaseYear).toBe('2021');
    expect(list[0].posterUrl).toBe('/api/tmdb/poster?path=%2Fdune2021.jpg');

    const details = await fetchTmdbMovieDetails('v3key', 438631, 'cs');
    expect(details.runtimeMin).toBe(155);
    expect(details.titleEn).toBe('Dune');
    expect(details.titleCs).toBe('Duna');
  });
});
