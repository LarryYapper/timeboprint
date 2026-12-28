import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkForAppUpdate, clearUpdateCheckCache, compareSemver, normalizeVersion } from './updater.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearUpdateCheckCache();
  vi.restoreAllMocks();
});

describe('updater', () => {
  it('normalizes and compares semver strings', () => {
    expect(normalizeVersion('v1.2.3+abc')).toBe('1.2.3');
    expect(compareSemver('1.1.0', '1.0.0')).toBe(1);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('0.9.5', '1.0.0')).toBe(-1);
  });

  it('detects a newer GitHub release and picks Setup .exe asset', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          tag_name: 'v1.2.0',
          html_url: 'https://github.com/LarryYapper/timeboprint/releases/tag/v1.2.0',
          body: 'Added remote On Air failover and setup wizard.',
          assets: [
            { name: 'TimeboPrint-Windows-x64.zip', browser_download_url: 'https://github.com/LarryYapper/timeboprint/releases/download/v1.2.0/TimeboPrint-Windows-x64.zip' },
            { name: 'TimeboPrint-Setup-x64.exe', browser_download_url: 'https://github.com/LarryYapper/timeboprint/releases/download/v1.2.0/TimeboPrint-Setup-x64.exe' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as unknown as typeof fetch;

    const res = await checkForAppUpdate('1.0.0', { force: true });
    expect(res.updateAvailable).toBe(true);
    expect(res.latestVersion).toBe('1.2.0');
    expect(res.fileName).toBe('TimeboPrint-Setup-x64.exe');
    expect(res.downloadUrl).toContain('TimeboPrint-Setup-x64.exe');
  });
});
