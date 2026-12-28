import { describe, expect, it } from 'vitest';
import { cleanBirthdayName, formatGroupedBirthdays } from './birthdays';

describe('birthdays formatting', () => {
  it('strips repetitive Narozeniny/Birthday prefix, suffix, and empty () while preserving age/nickname', () => {
    expect(cleanBirthdayName('Narozeniny (Eva) Van Anh Nguyenová (24)')).toBe(
      '(Eva) Van Anh Nguyenová (24)',
    );
    expect(cleanBirthdayName('Narozeniny Kay 謝小姐 ()')).toBe('Kay 謝小姐');
    expect(cleanBirthdayName("Alice's birthday")).toBe('Alice');
    expect(cleanBirthdayName('Birthday: Bob (30)')).toBe('Bob (30)');
  });

  it('groups multiple people sharing the same birthday date under one date label', () => {
    const formatted = formatGroupedBirthdays(
      [
        { name: 'Narozeniny (Eva) Van Anh Nguyenová (24)', date: '2026-12-24' },
        { name: 'Narozeniny Kay 謝小姐 ()', date: '2026-12-24' },
        { name: 'Narozeniny Pavel (31)', date: '2026-12-27' },
      ],
      (iso) => (iso === '2026-12-24' ? 'Čt 24.12.' : 'Ne 27.12.'),
    );
    expect(formatted).toBe('Čt 24.12. (Eva) Van Anh Nguyenová (24), Kay 謝小姐 · Ne 27.12. Pavel (31)');
  });
});
