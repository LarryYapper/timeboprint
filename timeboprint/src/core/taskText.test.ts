import { describe, it, expect } from 'vitest';
import { parseTaskText, plainTaskLabel } from './taskText';

describe('taskText', () => {
  it('parses markdown links and keeps human labels', () => {
    const segs = parseTaskText('Check [SuggestArr](https://github.com/giuseppe99barchetta/SuggestArr) soon');
    expect(segs).toEqual([
      { type: 'text', text: 'Check ' },
      { type: 'link', label: 'SuggestArr', href: 'https://github.com/giuseppe99barchetta/SuggestArr' },
      { type: 'text', text: ' soon' },
    ]);
    expect(plainTaskLabel('Check [SuggestArr](https://github.com/giuseppe99barchetta/SuggestArr) soon')).toBe('Check SuggestArr soon');
  });

  it('compacts raw URL labels inside markdown links while preserving full href', () => {
    const raw = '[https://www.instagram.com/p/DfhmmlrAPti/?utm_source=ig_web_copy_link](https://www.instagram.com/p/DfhmmlrAPti/?utm_source=ig_web_copy_link)';
    const segs = parseTaskText(raw);
    expect(segs).toEqual([
      {
        type: 'link',
        label: 'instagram.com/p/DfhmmlrAPti',
        href: 'https://www.instagram.com/p/DfhmmlrAPti/?utm_source=ig_web_copy_link',
      },
    ]);
  });

  it('parses bare URLs and trims unbalanced trailing punctuation', () => {
    const segs = parseTaskText('See https://example.com/docs/api?x=1.');
    expect(segs).toEqual([
      { type: 'text', text: 'See ' },
      { type: 'link', label: 'example.com/docs/api', href: 'https://example.com/docs/api?x=1' },
      { type: 'text', text: '.' },
    ]);
  });
});
