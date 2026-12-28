import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { BookSearchResultDTO } from '../shared/types.ts';

export class BookError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'BookError';
    this.status = status;
  }
}

const ALLOWED_COVER_HOSTS = new Set([
  'books.google.com',
  'books.googleusercontent.com',
  'covers.openlibrary.org',
  'lh3.googleusercontent.com',
]);

const MAX_COVER_BYTES = 8 * 1024 * 1024; // 8 MB

export function normalizeIsbn(raw: string): string | null {
  const cleaned = raw.replace(/[^0-9Xx]/g, '').toUpperCase();
  if (/^\d{13}$/.test(cleaned) || /^\d{9}[\dX]$/.test(cleaned)) {
    return cleaned;
  }
  return null;
}

export function isAllowedCoverUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return ALLOWED_COVER_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function cleanGoogleCoverUrl(raw: string): string {
  try {
    const u = new URL(raw.replace(/^http:\/\//i, 'https://'));
    u.searchParams.delete('edge');
    // Prefer higher-resolution zoom=1 when zoom=5 (tiny thumbnail) is returned
    if (u.searchParams.get('zoom') === '5') {
      u.searchParams.set('zoom', '1');
    }
    return u.toString();
  } catch {
    return raw.replace(/^http:\/\//i, 'https://');
  }
}

function toProxyUrl(coverUrl: string): string {
  return `/api/books/proxy-cover?url=${encodeURIComponent(coverUrl)}`;
}

interface GoogleBooksVolume {
  id?: string;
  volumeInfo?: {
    title?: string;
    subtitle?: string;
    authors?: string[];
    publisher?: string;
    publishedDate?: string;
    industryIdentifiers?: Array<{ type?: string; identifier?: string }>;
    imageLinks?: {
      large?: string;
      medium?: string;
      small?: string;
      thumbnail?: string;
      smallThumbnail?: string;
    };
  };
}

interface OpenLibraryDoc {
  key?: string;
  title?: string;
  author_name?: string[];
  publisher?: string[];
  first_publish_year?: number;
  cover_i?: number;
  cover_edition_key?: string;
  isbn?: string[];
}

async function searchGoogleBooks(query: string, isbn: string | null): Promise<BookSearchResultDTO[]> {
  const q = isbn ? `isbn:${isbn}` : query;
  const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=16&printType=books`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) return [];
  const data = (await res.json()) as { items?: GoogleBooksVolume[] };
  const items = data.items ?? [];
  const out: BookSearchResultDTO[] = [];
  for (const item of items) {
    const info = item.volumeInfo;
    if (!info?.title) continue;
    const links = info.imageLinks;
    const rawCover = links?.medium || links?.thumbnail || links?.small || links?.smallThumbnail;
    if (!rawCover) continue;
    const coverUrl = cleanGoogleCoverUrl(rawCover);
    if (!isAllowedCoverUrl(coverUrl)) continue;
    const ids = info.industryIdentifiers ?? [];
    const foundIsbn =
      ids.find((x) => x.type === 'ISBN_13')?.identifier ??
      ids.find((x) => x.type === 'ISBN_10')?.identifier ??
      isbn;
    out.push({
      id: `gb:${item.id ?? crypto.randomBytes(4).toString('hex')}`,
      title: info.title,
      author: (info.authors ?? []).join(', '),
      isbn: foundIsbn ?? null,
      publisher: info.publisher ?? null,
      year: info.publishedDate ? info.publishedDate.slice(0, 4) : null,
      coverUrl,
      proxyCoverUrl: toProxyUrl(coverUrl),
      source: 'google',
    });
  }
  return out;
}

async function searchOpenLibrary(query: string, isbn: string | null): Promise<BookSearchResultDTO[]> {
  const params = isbn
    ? `isbn=${encodeURIComponent(isbn)}`
    : `q=${encodeURIComponent(query)}`;
  const url = `https://openlibrary.org/search.json?${params}&limit=14&fields=key,title,author_name,publisher,first_publish_year,cover_i,isbn`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) return [];
  const data = (await res.json()) as { docs?: OpenLibraryDoc[] };
  const docs = data.docs ?? [];
  const out: BookSearchResultDTO[] = [];

  // When searching by ISBN, also include direct Open Library ISBN cover if available
  if (isbn && docs.length > 0) {
    const first = docs[0];
    const directUrl = `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`;
    out.push({
      id: `ol-isbn:${isbn}`,
      title: first.title ?? query,
      author: (first.author_name ?? []).join(', '),
      isbn,
      publisher: first.publisher?.[0] ?? null,
      year: first.first_publish_year ? String(first.first_publish_year) : null,
      coverUrl: directUrl,
      proxyCoverUrl: toProxyUrl(directUrl),
      source: 'openlibrary',
    });
  }

  for (const doc of docs) {
    if (!doc.title || !doc.cover_i) continue;
    const coverUrl = `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`;
    out.push({
      id: `ol:${doc.cover_i}`,
      title: doc.title,
      author: (doc.author_name ?? []).join(', '),
      isbn: doc.isbn?.[0] ?? isbn ?? null,
      publisher: doc.publisher?.[0] ?? null,
      year: doc.first_publish_year ? String(doc.first_publish_year) : null,
      coverUrl,
      proxyCoverUrl: toProxyUrl(coverUrl),
      source: 'openlibrary',
    });
  }
  return out;
}

export async function searchBooks(rawQuery: string): Promise<BookSearchResultDTO[]> {
  const query = rawQuery.trim();
  if (query.length < 2) return [];
  const isbn = normalizeIsbn(query);

  const [gbRes, olRes] = await Promise.allSettled([
    searchGoogleBooks(query, isbn),
    searchOpenLibrary(query, isbn),
  ]);

  const combined: BookSearchResultDTO[] = [];
  if (gbRes.status === 'fulfilled') combined.push(...gbRes.value);
  if (olRes.status === 'fulfilled') combined.push(...olRes.value);

  // Deduplicate by coverUrl
  const seen = new Set<string>();
  const deduped: BookSearchResultDTO[] = [];
  for (const item of combined) {
    if (seen.has(item.coverUrl)) continue;
    seen.add(item.coverUrl);
    deduped.push(item);
    if (deduped.length >= 18) break;
  }
  return deduped;
}

function extFromContentType(ct: string): string {
  const lower = ct.toLowerCase();
  if (lower.includes('png')) return '.png';
  if (lower.includes('webp')) return '.webp';
  if (lower.includes('gif')) return '.gif';
  return '.jpg';
}

function contentTypeFromExt(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    default:
      return 'image/jpeg';
  }
}

export async function fetchProxiedBookCover(
  rawUrl: string,
): Promise<{ buffer: Buffer; contentType: string }> {
  if (!isAllowedCoverUrl(rawUrl)) {
    throw new BookError('Unsupported book cover URL host.', 400);
  }
  const res = await fetch(rawUrl);
  if (!res.ok) {
    throw new BookError(`Failed to fetch book cover (${res.status}).`, 502);
  }
  const contentType = res.headers.get('content-type') || 'image/jpeg';
  if (!contentType.toLowerCase().startsWith('image/')) {
    throw new BookError('URL did not return an image.', 400);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length === 0 || buffer.length > MAX_COVER_BYTES) {
    throw new BookError('Book cover image size is invalid.', 400);
  }
  return { buffer, contentType };
}

export async function saveBookCover(
  dataDir: string,
  input: { sourceUrl?: string; dataUrl?: string },
): Promise<{ coverUrl: string; filename: string }> {
  const booksDir = path.join(dataDir, 'books');
  await fsp.mkdir(booksDir, { recursive: true });

  let buffer: Buffer;
  let ext: string;

  if (input.dataUrl) {
    const match = input.dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      throw new BookError('Invalid image data URL. Use PNG, JPEG, WebP, or GIF.', 400);
    }
    ext = extFromContentType(match[1]);
    buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (buffer.length === 0 || buffer.length > MAX_COVER_BYTES) {
      throw new BookError('Uploaded image is empty or exceeds 8 MB.', 400);
    }
  } else if (input.sourceUrl) {
    const fetched = await fetchProxiedBookCover(input.sourceUrl);
    buffer = fetched.buffer;
    ext = extFromContentType(fetched.contentType);
  } else {
    throw new BookError('Provide either sourceUrl or dataUrl.', 400);
  }

  const hash = crypto.createHash('sha1').update(buffer).digest('hex').slice(0, 16);
  const filename = `${hash}${ext}`;
  const fullPath = path.join(booksDir, filename);
  await fsp.writeFile(fullPath, buffer);
  return { coverUrl: `/api/books/cover/${filename}`, filename };
}

export async function serveBookCover(
  dataDir: string,
  filename: string,
): Promise<{ buffer: Buffer; contentType: string }> {
  if (!/^[a-f0-9]{16}\.(jpg|png|webp|gif)$/i.test(filename)) {
    throw new BookError('Invalid book cover filename.', 400);
  }
  const fullPath = path.join(dataDir, 'books', filename);
  try {
    const buffer = await fsp.readFile(fullPath);
    return { buffer, contentType: contentTypeFromExt(path.extname(filename)) };
  } catch {
    throw new BookError('Book cover not found.', 404);
  }
}
