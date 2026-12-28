import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookConfig, SecretsStatus } from '../../shared/types.ts';
import { api } from '../api/client';
import * as bookColor from '../core/bookColor';
import { DEFAULT_SETTINGS, DEFAULT_SKELETON } from '../constants';
import { resetStoreTimersForTest, usePlanner } from '../store/usePlanner';
import { BooksDialog } from './BooksDialog';
import { Planner } from './Planner';

const SECRETS: SecretsStatus = {
  hasTodoistToken: false,
  todoistUserIdDetected: null,
  hasGoogleCredentials: false,
  googleClientId: '',
  googleConnected: false,
  googleRedirectUri: 'http://localhost:5173/api/auth/google/callback',
  hasTmdbKey: false,
};

const SAMPLE_BOOK: BookConfig = {
  id: 'book-1',
  title: 'Duna',
  author: 'Frank Herbert',
  coverUrl: '/api/books/cover/0123456789abcdef.jpg',
  dominantColor: '#c85a28',
  palette: ['#c85a28', '#2c5e7a', '#d9a441', '#4a3728'],
};

beforeEach(() => {
  resetStoreTimersForTest();
  vi.restoreAllMocks();
  vi.spyOn(api, 'saveDay').mockImplementation(async (d) => d);
  vi.spyOn(api, 'saveSettings').mockImplementation(async (patch) => ({
    ...usePlanner.getState().settings,
    ...patch,
  }));
  usePlanner.setState({
    doc: {
      date: '2026-12-16',
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: DEFAULT_SKELETON.map((b) => ({ ...b })),
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: { ...DEFAULT_SETTINGS, language: 'cs', tvShows: [], books: [] },
    secretsStatus: SECRETS,
    birthdays: [],
    upcomingBirthdays: { today: [], nextWeek: [], thisMonth: [] },
    allDayEvents: [],
    todoistTasks: [],
    todoistProjects: [],
    tvAiringByDate: {},
    selectedId: null,
  });
});

describe('Books masthead miniature, color lock & BooksDialog', () => {
  it('keeps empty masthead clean when no books exist, and renders book miniature + dominant-colored 15m block and manual-block conversion', async () => {
    const { container, rerender } = render(<Planner />);
    expect(container.querySelector('.page__tv-corner')).toBeNull();

    act(() => {
      usePlanner.setState({
        settings: {
          ...DEFAULT_SETTINGS,
          language: 'cs',
          books: [SAMPLE_BOOK],
        },
      });
    });
    rerender(<Planner />);

    expect(screen.getByAltText('Duna')).toBeInTheDocument();

    // Placing book on an empty slot creates a 15-min block colored in dominantColor
    act(() => {
      usePlanner.getState().placeBookOnGrid(SAMPLE_BOOK, 15 * 60);
    });
    const created = usePlanner
      .getState()
      .doc!.blocks.find((b) => b.sourceId === 'book:book-1');
    expect(created).toBeDefined();
    expect(created?.startMin).toBe(15 * 60);
    expect(created?.endMin).toBe(15 * 60 + 15);
    expect(created?.color).toBe('#c85a28');
    expect(created?.coverUrl).toBe(SAMPLE_BOOK.coverUrl);
    // assignColors must preserve locked book cover color
    expect(usePlanner.getState().colorMap[created!.id]).toBe('#c85a28');

    rerender(<Planner />);
    expect(container.querySelector('.block--book')).not.toBeNull();
    expect(container.querySelector('.block__cover')).not.toBeNull();

    // Placing book onto an existing manual block converts & colors that manual block
    act(() => {
      usePlanner.getState().addManualBlock({ startMin: 16 * 60, durMin: 45 }, 'Večerní čtení');
    });
    const manualBlock = usePlanner
      .getState()
      .doc!.blocks.find((b) => b.label === 'Večerní čtení')!;
    act(() => {
      usePlanner.getState().placeBookOnGrid(SAMPLE_BOOK, 16 * 60 + 15);
    });
    const converted = usePlanner
      .getState()
      .doc!.blocks.find((b) => b.id === manualBlock.id)!;
    expect(converted.startMin).toBe(16 * 60);
    expect(converted.endMin).toBe(16 * 60 + 45);
    expect(converted.color).toBe('#c85a28');
    expect(converted.coverUrl).toBe(SAMPLE_BOOK.coverUrl);
    expect(converted.lockColor).toBe(true);
  });

  it('searches editions in BooksDialog, lets user pick a cover & swatch, and saves the book', async () => {
    vi.spyOn(api, 'searchBooks').mockResolvedValue({
      results: [
        {
          id: 'gb:1',
          title: 'Project Hail Mary',
          author: 'Andy Weir',
          isbn: '9780593135204',
          publisher: 'Ballantine',
          year: '2021',
          coverUrl: 'https://books.google.com/books/content?id=1',
          proxyCoverUrl: '/api/books/proxy-cover?url=https%3A%2F%2Fbooks.google.com%2Fbooks%2Fcontent%3Fid%3D1',
          source: 'google',
        },
      ],
    });
    vi.spyOn(api, 'saveBookCover').mockResolvedValue({
      coverUrl: '/api/books/cover/abcdef0123456789.jpg',
      filename: 'abcdef0123456789.jpg',
    });
    vi.spyOn(bookColor, 'extractPaletteFromImageUrl').mockResolvedValue({
      dominantColor: '#d23830',
      palette: ['#d23830', '#3077b5', '#eca621', '#588985'],
    });

    render(<BooksDialog onClose={() => {}} />);

    await userEvent.type(
      screen.getByPlaceholderText(/Hledat název, autora nebo ISBN/i),
      'Hail Mary',
    );
    const editionBtn = await screen.findByRole('button', { name: /Project Hail Mary/i });
    await userEvent.click(editionBtn);

    expect(await screen.findByDisplayValue('Project Hail Mary')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Přidat knihu' }));

    const savedBooks = usePlanner.getState().settings.books ?? [];
    expect(savedBooks).toHaveLength(1);
    expect(savedBooks[0].title).toBe('Project Hail Mary');
    expect(savedBooks[0].coverUrl).toBe('/api/books/cover/abcdef0123456789.jpg');
  });
});
