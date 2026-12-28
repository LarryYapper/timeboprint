import fs from 'node:fs/promises';
import path from 'node:path';
import type { UpdateCheckResponse } from '../shared/types.ts';

const GITHUB_OWNER = 'LarryYapper';
const GITHUB_REPO = 'timeboprint';
const CACHE_TTL_MS = 15 * 60_000;
const REQUEST_TIMEOUT_MS = 10_000;

interface CacheEntry {
  result: UpdateCheckResponse;
  expiresAt: number;
}

let cachedCheck: CacheEntry | null = null;

export function clearUpdateCheckCache(): void {
  cachedCheck = null;
}

export function normalizeVersion(raw?: string | null): string {
  if (!raw) return '0.0.0';
  let cleaned = raw.trim();
  const plusIdx = cleaned.indexOf('+');
  if (plusIdx >= 0) cleaned = cleaned.slice(0, plusIdx);
  cleaned = cleaned.replace(/^v/i, '').trim();
  return cleaned || '0.0.0';
}

export function compareSemver(aRaw: string, bRaw: string): number {
  const a = normalizeVersion(aRaw).split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const b = normalizeVersion(bRaw).split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export async function readAppVersion(appRoot: string): Promise<string> {
  if (process.env.TIMEBOPRINT_APP_VERSION?.trim()) {
    return normalizeVersion(process.env.TIMEBOPRINT_APP_VERSION);
  }
  try {
    const raw = await fs.readFile(path.join(appRoot, 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: string };
    return normalizeVersion(parsed.version);
  } catch {
    return '1.0.0';
  }
}

interface GitHubAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubRelease {
  tag_name?: string;
  html_url?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: GitHubAsset[];
}

export async function checkForAppUpdate(
  currentVersionRaw: string,
  opts?: { force?: boolean },
): Promise<UpdateCheckResponse> {
  const currentVersion = normalizeVersion(currentVersionRaw);
  if (!opts?.force && cachedCheck && cachedCheck.expiresAt > Date.now() && cachedCheck.result.currentVersion === currentVersion) {
    return cachedCheck.result;
  }

  const checkedAt = new Date().toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `TimeboPrint/${currentVersion}`,
      },
      signal: controller.signal,
    });

    if (res.status === 404) {
      const result: UpdateCheckResponse = {
        currentVersion,
        latestVersion: null,
        updateAvailable: false,
        releaseUrl: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`,
        releaseNotes: null,
        downloadUrl: null,
        fileName: null,
        checkedAt,
      };
      cachedCheck = { result, expiresAt: Date.now() + CACHE_TTL_MS };
      return result;
    }

    if (!res.ok) {
      return {
        currentVersion,
        latestVersion: null,
        updateAvailable: false,
        releaseUrl: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`,
        releaseNotes: null,
        downloadUrl: null,
        fileName: null,
        checkedAt,
        error: `GitHub API returned HTTP ${res.status}`,
      };
    }

    const release = (await res.json()) as GitHubRelease;
    const latestVersion = normalizeVersion(release.tag_name);
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const preferredAsset =
      assets.find((a) => typeof a.name === 'string' && /setup.*\.exe$/i.test(a.name))
      ?? assets.find((a) => typeof a.name === 'string' && /\.exe$/i.test(a.name))
      ?? assets.find((a) => typeof a.name === 'string' && /windows.*\.zip$/i.test(a.name))
      ?? null;

    const updateAvailable = compareSemver(latestVersion, currentVersion) > 0;
    const result: UpdateCheckResponse = {
      currentVersion,
      latestVersion,
      updateAvailable,
      releaseUrl: release.html_url ?? `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`,
      releaseNotes: typeof release.body === 'string' ? release.body.trim().slice(0, 1200) : null,
      downloadUrl: preferredAsset?.browser_download_url ?? null,
      fileName: preferredAsset?.name ?? null,
      checkedAt,
    };
    cachedCheck = { result, expiresAt: Date.now() + CACHE_TTL_MS };
    return result;
  } catch (err) {
    return {
      currentVersion,
      latestVersion: null,
      updateAvailable: false,
      releaseUrl: `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`,
      releaseNotes: null,
      downloadUrl: null,
      fileName: null,
      checkedAt,
      error: err instanceof Error ? err.message : 'Update check failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}
