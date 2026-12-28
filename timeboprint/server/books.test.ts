import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BookError,
  isAllowedCoverUrl,
  normalizeIsbn,
  saveBookCover,
  searchBooks,
  serveBookCover,
} from './books.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('server/books', () => {
  it('normalizes valid ISBN-10 and ISBN-13 and rejects non-ISBN strings', () => {
    expect(normalizeIsbn('978-80-257-3211-3')).toBe('9788025732113');
    expect(normalizeIsbn('0-306-40615-2')).toBe('0306406152');
    expect(normalizeIsbn('Dune Herbert')).toBeNull();
  });

  it('allowlists only safe book cover hosts', () => {
    expect(isAllowedCoverUrl('https://books.google.com/books/content?id=123')).toBe(true);
    expect(isAllowedCoverUrl('https://covers.openlibrary.org/b/id/42-M.jpg')).toBe(true);
    expect(isAllowedCoverUrl('http://localhost:5173/api/secrets')).toBe(false);
    expect(isAllowedCoverUrl('https://evil.example.com/a.jpg')).toBe(false);
  });

  it('merges Google Books and Open Library edition results', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('googleapis.com/books')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'gb1',
                volumeInfo: {
                  title: 'Duna',
                  authors: ['Frank Herbert'],
                  publisher: 'Baronet',
                  publishedDate: '2020',
                  industryIdentifiers: [{ type: 'ISBN_13', identifier: '9788026912345' }],
                  imageLinks: {
                    thumbnail: 'http://books.google.com/books/content?id=gb1&printsec=frontcover&img=1&zoom=5&edge=curl',
                  },
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          docs: [
            {
              key: '/works/OL1W',
              title: 'Dune',
              author_name: ['Frank Herbert'],
              first_publish_year: 1965,
              cover_i: 889911,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const results = await searchBooks('Dune');
    expect(results).toHaveLength(2);
    expect(results[0].source).toBe('google');
    expect(results[0].coverUrl).toContain('https://books.google.com/');
    expect(results[0].coverUrl).not.toContain('edge=curl');
    expect(results[0].coverUrl).toContain('zoom=1');
    expect(results[1].source).toBe('openlibrary');
    expect(results[1].coverUrl).toBe('https://covers.openlibrary.org/b/id/889911-M.jpg');
  });

  it('saves and serves uploaded dataUrl covers and rejects traversal filenames', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'timebo-books-'));
    try {
      const tinyPngBase64 =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const saved = await saveBookCover(tmpDir, {
        dataUrl: `data:image/png;base64,${tinyPngBase64}`,
      });
      expect(saved.coverUrl).toMatch(/^\/api\/books\/cover\/[a-f0-9]{16}\.png$/);

      const served = await serveBookCover(tmpDir, saved.filename);
      expect(served.contentType).toBe('image/png');
      expect(served.buffer.length).toBeGreaterThan(0);

      await expect(serveBookCover(tmpDir, '../secrets.json')).rejects.toThrow(BookError);
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
