import { nanoid } from 'nanoid';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BookConfig, BookSearchResultDTO } from '../../shared/types.ts';
import { api } from '../api/client';
import { extractPaletteFromImageUrl, FALLBACK_BOOK_PALETTE } from '../core/bookColor';
import { useT } from '../i18n';
import { usePlanner } from '../store/usePlanner';

const MAX_ACTIVE_BOOKS = 3;
const EMPTY_BOOKS: BookConfig[] = [];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export function BooksDialog({ onClose }: { onClose: () => void }) {
  const { t } = useT();
  const books = usePlanner((s) => s.settings.books ?? EMPTY_BOOKS);
  const updateSettings = usePlanner((s) => s.updateSettings);

  const [editingBookId, setEditingBookId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<BookSearchResultDTO[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  const [draftTitle, setDraftTitle] = useState('');
  const [draftAuthor, setDraftAuthor] = useState('');
  const [draftIsbn, setDraftIsbn] = useState<string | undefined>(undefined);
  const [draftCoverUrl, setDraftCoverUrl] = useState<string | null>(null);
  const [draftColor, setDraftColor] = useState<string>(FALLBACK_BOOK_PALETTE[0]);
  const [draftPalette, setDraftPalette] = useState<string[]>([...FALLBACK_BOOK_PALETTE]);
  const [savingCover, setSavingCover] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const editingBook = editingBookId ? books.find((b) => b.id === editingBookId) ?? null : null;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      void api
        .searchBooks(q)
        .then((res) => {
          if (!cancelled) {
            setResults(res.results);
            setHasSearched(true);
            setSearching(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setSearchError(err instanceof Error ? err.message : 'Book search failed.');
            setSearching(false);
          }
        });
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const applyLocalImageFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) return;
      setSavingCover(true);
      setCoverError(null);
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const [saved, extracted] = await Promise.all([
          api.saveBookCover({ dataUrl }),
          extractPaletteFromImageUrl(dataUrl),
        ]);
        if (editingBookId) {
          const current = usePlanner.getState().settings.books ?? [];
          await updateSettings({
            books: current.map((b) =>
              b.id === editingBookId
                ? {
                    ...b,
                    coverUrl: saved.coverUrl,
                    dominantColor: extracted.dominantColor,
                    palette: extracted.palette,
                  }
                : b,
            ),
          });
        } else {
          setDraftCoverUrl(saved.coverUrl);
          setDraftColor(extracted.dominantColor);
          setDraftPalette(extracted.palette);
        }
      } catch (err) {
        setCoverError(err instanceof Error ? err.message : 'Failed to save cover image.');
      } finally {
        setSavingCover(false);
      }
    },
    [editingBookId, updateSettings],
  );

  // Global Ctrl+V image paste support while dialog is open
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void applyLocalImageFile(file);
            return;
          }
        }
      }
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [applyLocalImageFile]);

  async function handleSelectSearchEdition(item: BookSearchResultDTO) {
    setSavingCover(true);
    setCoverError(null);
    try {
      const [saved, extracted] = await Promise.all([
        api.saveBookCover({ sourceUrl: item.coverUrl }),
        extractPaletteFromImageUrl(item.proxyCoverUrl),
      ]);
      if (editingBookId) {
        const current = usePlanner.getState().settings.books ?? [];
        await updateSettings({
          books: current.map((b) =>
            b.id === editingBookId
              ? {
                  ...b,
                  coverUrl: saved.coverUrl,
                  dominantColor: extracted.dominantColor,
                  palette: extracted.palette,
                  ...(item.isbn ? { isbn: item.isbn } : {}),
                }
              : b,
          ),
        });
      } else {
        setDraftTitle((prev) => prev.trim() || item.title);
        setDraftAuthor((prev) => prev.trim() || item.author);
        setDraftIsbn(item.isbn ?? undefined);
        setDraftCoverUrl(saved.coverUrl);
        setDraftColor(extracted.dominantColor);
        setDraftPalette(extracted.palette);
      }
    } catch (err) {
      setCoverError(err instanceof Error ? err.message : 'Failed to save selected cover.');
    } finally {
      setSavingCover(false);
    }
  }

  function patchBook(id: string, patch: Partial<BookConfig>) {
    const current = usePlanner.getState().settings.books ?? [];
    void updateSettings({
      books: current.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  }

  function removeBook(id: string) {
    if (editingBookId === id) setEditingBookId(null);
    const current = usePlanner.getState().settings.books ?? [];
    void updateSettings({
      books: current.filter((b) => b.id !== id),
    });
  }

  async function handleSaveNewBook() {
    const title = draftTitle.trim();
    if (!title || books.length >= MAX_ACTIVE_BOOKS) return;
    const nextBook: BookConfig = {
      id: nanoid(8),
      title,
      ...(draftAuthor.trim() ? { author: draftAuthor.trim() } : {}),
      ...(draftIsbn ? { isbn: draftIsbn } : {}),
      coverUrl: draftCoverUrl,
      dominantColor: draftColor,
      palette: draftPalette.length > 0 ? draftPalette : [...FALLBACK_BOOK_PALETTE],
    };
    const current = usePlanner.getState().settings.books ?? [];
    await updateSettings({ books: [...current, nextBook] });
    setDraftTitle('');
    setDraftAuthor('');
    setDraftIsbn(undefined);
    setDraftCoverUrl(null);
    setDraftColor(FALLBACK_BOOK_PALETTE[0]);
    setDraftPalette([...FALLBACK_BOOK_PALETTE]);
    setQuery('');
    setResults([]);
    setHasSearched(false);
  }

  const trimmedQuery = query.trim();
  const activeResults = trimmedQuery.length >= 2 ? results : [];
  const activeSearching = trimmedQuery.length >= 2 && searching;
  const atLimit = !editingBook && books.length >= MAX_ACTIVE_BOOKS;

  return (
    <div
      className="dialog dialog--books no-print"
      role="dialog"
      aria-modal="true"
      aria-label={t.bookDialogTitle}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog__card dialog__card--books">
        <div className="tv-head-row">
          <h3>{t.bookDialogTitle}</h3>
          <div className="tv-head-controls">
            <button type="button" className="btn btn--sm" onClick={onClose}>
              {t.close}
            </button>
          </div>
        </div>

        <div className="dialog__hint" style={{ marginBottom: 10 }}>
          {t.bookShelfLimitHint}
        </div>

        {books.length > 0 && (
          <div className="book-active-list">
            {books.map((book) => {
              const isEditing = editingBookId === book.id;
              const swatches = book.palette?.length ? book.palette : FALLBACK_BOOK_PALETTE;
              return (
                <div
                  key={book.id}
                  className={`book-active-card${isEditing ? ' is-editing' : ''}`}
                  style={{ borderLeftColor: book.dominantColor }}
                >
                  <button
                    type="button"
                    className="book-active-card__cover-btn"
                    onClick={() => setEditingBookId(isEditing ? null : book.id)}
                    title={book.title}
                  >
                    {book.coverUrl ? (
                      <img className="book-active-card__cover" src={book.coverUrl} alt={book.title} />
                    ) : (
                      <span
                        className="book-active-card__fallback"
                        style={{ background: book.dominantColor }}
                      >
                        {book.title.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                  </button>
                  <div className="book-active-card__body">
                    <input
                      className="book-active-card__title-input"
                      aria-label={t.bookTitlePlaceholder}
                      value={book.title}
                      onChange={(e) => patchBook(book.id, { title: e.target.value })}
                    />
                    {book.author && <div className="book-active-card__author">{book.author}</div>}
                    <div className="book-swatches" role="group" aria-label={t.bookSwatchesLabel}>
                      {swatches.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          className={`book-swatch${book.dominantColor.toLowerCase() === hex.toLowerCase() ? ' is-on' : ''}`}
                          style={{ background: hex }}
                          aria-label={hex}
                          aria-pressed={book.dominantColor.toLowerCase() === hex.toLowerCase()}
                          onClick={() => patchBook(book.id, { dominantColor: hex })}
                        />
                      ))}
                      <input
                        type="color"
                        className="book-swatch-custom"
                        value={book.dominantColor}
                        aria-label={`${book.title} color`}
                        onChange={(e) => patchBook(book.id, { dominantColor: e.target.value })}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn--icon btn--ghost btn--sm"
                    aria-label={t.bookRemoveAria(book.title)}
                    onClick={() => removeBook(book.id)}
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <div className="book-picker">
          {editingBook && (
            <div className="book-picker__mode-bar">
              <span>{t.bookReplaceCoverHint(editingBook.title)}</span>
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => setEditingBookId(null)}
              >
                {t.bookCancelReplace}
              </button>
            </div>
          )}

          {atLimit ? (
            <div className="dialog__hint">{t.bookMaxReached}</div>
          ) : (
            <>
              <div className="book-picker__inputs">
                <input
                  className="input book-picker__search"
                  aria-label={t.bookSearchPlaceholder}
                  placeholder={t.bookSearchPlaceholder}
                  value={query}
                  onChange={(e) => {
                    const next = e.target.value;
                    setQuery(next);
                    if (next.trim().length < 2) {
                      setResults([]);
                      setHasSearched(false);
                      setSearching(false);
                      setSearchError(null);
                    }
                  }}
                />
                <div
                  className={`book-dropzone${dropActive ? ' is-over' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropActive(true);
                  }}
                  onDragLeave={() => setDropActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDropActive(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void applyLocalImageFile(file);
                  }}
                >
                  <span className="book-dropzone__text">{t.bookPasteZone}</span>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {t.bookUploadBtn}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void applyLocalImageFile(file);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>

              {savingCover && <div className="dialog__hint">{t.bookSavingCover}</div>}
              {coverError && (
                <div className="toolbar__banner toolbar__banner--error" style={{ borderRadius: 4, marginTop: 6 }}>
                  <span>{coverError}</span>
                </div>
              )}
              {activeSearching && <div className="dialog__hint">{t.bookSearching}</div>}
              {searchError && (
                <div className="toolbar__banner toolbar__banner--error" style={{ borderRadius: 4, marginTop: 6 }}>
                  <span>{searchError}</span>
                </div>
              )}
              {!activeSearching && hasSearched && trimmedQuery.length >= 2 && activeResults.length === 0 && !searchError && (
                <div className="dialog__hint">{t.bookNoResults}</div>
              )}

              {activeResults.length > 0 && (
                <div className="book-gallery-wrap">
                  <div className="book-gallery__hint">{t.bookPickEditionHint}</div>
                  <div className="book-gallery">
                    {activeResults.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        className="book-edition"
                        title={`${r.title}${r.author ? ` — ${r.author}` : ''}${r.publisher ? ` (${r.publisher})` : ''}`}
                        onClick={() => void handleSelectSearchEdition(r)}
                      >
                        <img
                          className="book-edition__img"
                          src={r.proxyCoverUrl}
                          alt={r.title}
                          loading="lazy"
                        />
                        <span className="book-edition__meta">
                          {r.year || r.publisher?.slice(0, 12) || (r.source === 'google' ? 'GB' : 'OL')}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!editingBook && (
                <div className="book-draft">
                  <div
                    className="book-draft__preview"
                    style={{ borderColor: draftColor }}
                  >
                    {draftCoverUrl ? (
                      <img className="book-draft__img" src={draftCoverUrl} alt={draftTitle || 'Cover'} />
                    ) : (
                      <span className="book-draft__placeholder" style={{ background: draftColor }}>
                        {draftTitle.trim() ? draftTitle.trim().slice(0, 2).toUpperCase() : 'BK'}
                      </span>
                    )}
                  </div>
                  <div className="book-draft__fields">
                    <div className="book-draft__row">
                      <input
                        className="input"
                        style={{ flex: 2 }}
                        placeholder={t.bookTitlePlaceholder}
                        aria-label={t.bookTitlePlaceholder}
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                      />
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        placeholder={t.bookAuthorPlaceholder}
                        aria-label={t.bookAuthorPlaceholder}
                        value={draftAuthor}
                        onChange={(e) => setDraftAuthor(e.target.value)}
                      />
                    </div>
                    <div className="book-draft__row book-draft__row--bottom">
                      <div className="book-swatches" role="group" aria-label={t.bookSwatchesLabel}>
                        <span className="book-swatches__label">{t.bookSwatchesLabel}</span>
                        {draftPalette.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className={`book-swatch${draftColor.toLowerCase() === hex.toLowerCase() ? ' is-on' : ''}`}
                            style={{ background: hex }}
                            aria-label={hex}
                            aria-pressed={draftColor.toLowerCase() === hex.toLowerCase()}
                            onClick={() => setDraftColor(hex)}
                          />
                        ))}
                        <input
                          type="color"
                          className="book-swatch-custom"
                          value={draftColor}
                          aria-label={t.bookSwatchesLabel}
                          onChange={(e) => setDraftColor(e.target.value)}
                        />
                      </div>
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        disabled={!draftTitle.trim() || savingCover}
                        onClick={() => void handleSaveNewBook()}
                      >
                        {t.bookSaveNewBtn}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
