import type { UpcomingBirthday } from '../../shared/types.ts';

/**
 * Strip repetitive "Narozeniny" / "Birthday" labels and empty "()"
 * while keeping nicknames like "(Eva)" and ages like "(24)" intact.
 */
export function cleanBirthdayName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const cleaned = trimmed
    .replace(/^(?:narozeniny|birthday)\b[\s:\-–]*/i, '')
    .replace(/[\s:\-–]*(?:'s|’s)?\s*\bbirthday\b$/i, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || trimmed;
}

/**
 * Group upcoming birthdays sharing the same date under one date prefix:
 * e.g. "Čt 24.12. (Eva) Van Anh Nguyenová (24), Kay 謝小姐 · Ne 27.12. Pavel"
 */
export function formatGroupedBirthdays(
  items: readonly UpcomingBirthday[],
  formatDate: (iso: string) => string,
): string {
  if (items.length === 0) return '';
  const byDate = new Map<string, string[]>();
  for (const b of items) {
    const name = cleanBirthdayName(b.name);
    if (!name) continue;
    const list = byDate.get(b.date);
    if (list) {
      if (!list.includes(name)) list.push(name);
    } else {
      byDate.set(b.date, [name]);
    }
  }
  const groups: string[] = [];
  for (const [date, names] of byDate.entries()) {
    groups.push(`${formatDate(date)} ${names.join(', ')}`);
  }
  return groups.join(' · ');
}
