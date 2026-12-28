import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addDaysISO, todayISOInZone } from '../../shared/date.ts';
import { DEFAULT_SETTINGS } from '../constants';
import { usePlanner } from '../store/usePlanner';
import { ReschedulePopover } from './ReschedulePopover';

beforeEach(() => {
  usePlanner.setState({ settings: { ...DEFAULT_SETTINGS, language: 'en' } });
});

const DOW_SHORT = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
function weekdayShortISO(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return DOW_SHORT[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

const ANCHOR = new DOMRect(100, 100, 30, 30);

function currentMonthLabel(todayIso: string): string {
  const [y, m] = todayIso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function anotherDayInSameMonth(todayIso: string): string {
  const [y, m, d] = todayIso.split('-').map(Number);
  const altDay = d === 1 ? 2 : 1;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(altDay).padStart(2, '0')}`;
}

describe('ReschedulePopover', () => {
  it('opens on the current month with today highlighted and ignores the old task due date', () => {
    const today = todayISOInZone();
    const sameMonthOtherDay = anotherDayInSameMonth(today);

    const { rerender, container } = render(
      <ReschedulePopover
        currentDueDate="2020-09-06"
        anchorRect={ANCHOR}
        onSelectDate={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText(currentMonthLabel(today))).toBeInTheDocument();
    const todayBtn = screen.getByLabelText(`Schedule for ${today}`);
    expect(todayBtn.classList.contains('is-today')).toBe(true);
    expect(container.querySelector('.is-current')).toBeNull();

    rerender(
      <ReschedulePopover
        currentDueDate={sameMonthOtherDay}
        anchorRect={ANCHOR}
        onSelectDate={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const otherBtn = screen.getByLabelText(`Schedule for ${sameMonthOtherDay}`);
    expect(otherBtn.classList.contains('is-today')).toBe(false);
    expect(otherBtn.classList.contains('is-current')).toBe(false);
  });

  it('renders dynamic weekday badges on symbol buttons and emits expected dates', async () => {
    const today = todayISOInZone();
    const tomorrow = addDaysISO(today, 1);
    const onSelectDate = vi.fn();

    const { rerender } = render(
      <ReschedulePopover
        currentDueDate="2020-09-06"
        anchorRect={ANCHOR}
        onSelectDate={onSelectDate}
        onClose={vi.fn()}
      />,
    );

    const todayPreset = screen.getByRole('button', { name: new RegExp(`Today \\(${weekdayShortISO(today)} ${today}\\)`) });
    expect(todayPreset.querySelector('.resched-pop__wd')?.textContent).toBe(weekdayShortISO(today));
    expect(todayPreset.classList.contains('resched-pop__sym-btn--today')).toBe(true);
    expect(todayPreset.style.getPropertyValue('--sym-color')).toBe('#058527');

    const tomorrowPreset = screen.getByRole('button', { name: new RegExp(`Tomorrow \\(${weekdayShortISO(tomorrow)} ${tomorrow}\\)`) });
    expect(tomorrowPreset.querySelector('.resched-pop__wd')?.textContent).toBe(weekdayShortISO(tomorrow));
    expect(tomorrowPreset.classList.contains('resched-pop__sym-btn--tomorrow')).toBe(true);
    expect(tomorrowPreset.style.getPropertyValue('--sym-color')).toBe('#e06b00');

    const weekendPreset = screen.getByRole('button', { name: /Weekend/ });
    const weekendIso = weekendPreset.getAttribute('aria-label')!.match(/\d{4}-\d{2}-\d{2}/)![0];
    expect(weekendPreset.querySelector('.resched-pop__wd')?.textContent).toBe(weekdayShortISO(weekendIso));
    expect(weekendPreset.classList.contains('resched-pop__sym-btn--weekend')).toBe(true);
    expect(weekendPreset.style.getPropertyValue('--sym-color')).toBe('#246fe0');

    const nextMonPreset = screen.getByRole('button', { name: /Next Monday/ });
    const nextMonIso = nextMonPreset.getAttribute('aria-label')!.match(/\d{4}-\d{2}-\d{2}/)![0];
    expect(nextMonPreset.querySelector('.resched-pop__wd')?.textContent).toBe('Mo');
    expect(nextMonPreset.classList.contains('resched-pop__sym-btn--next-mon')).toBe(true);
    expect(nextMonPreset.style.getPropertyValue('--sym-color')).toBe('#692fc2');

    await userEvent.click(tomorrowPreset);
    expect(onSelectDate).toHaveBeenLastCalledWith(tomorrow);

    await userEvent.click(weekendPreset);
    expect(onSelectDate).toHaveBeenLastCalledWith(weekendIso);

    await userEvent.click(nextMonPreset);
    expect(onSelectDate).toHaveBeenLastCalledWith(nextMonIso);

    await userEvent.click(screen.getByRole('button', { name: 'No date' }));
    expect(onSelectDate).toHaveBeenLastCalledWith(null);

    // Hide Today symbol button when the task is already due today
    rerender(
      <ReschedulePopover
        currentDueDate={today}
        anchorRect={ANCHOR}
        onSelectDate={onSelectDate}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: /^Today \(/ })).toBeNull();
  });

  it('previews target date in the calendar grid when hovering a quick symbol button', async () => {
    const today = todayISOInZone();
    const tomorrow = addDaysISO(today, 1);
    const sameMonth = tomorrow.slice(0, 7) === today.slice(0, 7);

    render(
      <ReschedulePopover
        currentDueDate="2020-09-06"
        anchorRect={ANCHOR}
        onSelectDate={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const tomorrowPreset = screen.getByRole('button', { name: /Tomorrow/ });
    await userEvent.hover(tomorrowPreset);

    if (sameMonth) {
      expect(screen.getByLabelText(`Schedule for ${tomorrow}`).classList.contains('is-preview')).toBe(true);
      await userEvent.unhover(tomorrowPreset);
      expect(screen.getByLabelText(`Schedule for ${tomorrow}`).classList.contains('is-preview')).toBe(false);
    } else {
      // Tomorrow crosses into next month; stepping forward reveals preview cell
      await userEvent.click(screen.getByLabelText('Next month'));
      await userEvent.hover(tomorrowPreset);
      expect(screen.getByLabelText(`Schedule for ${tomorrow}`).classList.contains('is-preview')).toBe(true);
    }
  });
});
