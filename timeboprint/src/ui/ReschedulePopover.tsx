import { useEffect, useMemo, useRef, useState } from 'react';
import { addDaysISO, clamp, todayISOInZone } from '../../shared/date.ts';
import { formatMonthYear, formatPresetTooltip, useT, WEEKDAY_HEADERS, weekdayShortISO } from '../i18n';
import { BriefcaseIcon, CouchIcon, NoDateIcon, SunIcon, TodayDotIcon } from './TaskIcons';

interface Props {
  currentDueDate: string | null;
  anchorRect: DOMRect;
  onSelectDate: (date: string | null) => void;
  onClose: () => void;
}

function nextWeekendISO(today: string): string {
  const [y, m, d] = today.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
  const delta = dow === 6 ? 1 : dow === 0 ? 6 : 6 - dow;
  return addDaysISO(today, delta);
}

function nextMondayISO(today: string): string {
  const [y, m, d] = today.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const delta = dow === 1 ? 7 : (8 - dow) % 7;
  return addDaysISO(today, delta);
}

function formatISO(y: number, mZero: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(mZero + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function ReschedulePopover({ currentDueDate, anchorRect, onSelectDate, onClose }: Props) {
  const { lang, t } = useT();
  const today = todayISOInZone();
  const [todayY, todayM] = today.split('-').map(Number);

  const [viewYear, setViewYear] = useState(todayY);
  const [viewMonth, setViewMonth] = useState(todayM - 1); // 0-indexed
  const [hoveredPreset, setHoveredPreset] = useState<{ iso: string; color: string } | null>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onPointerDown(e: MouseEvent) {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const tomorrow = addDaysISO(today, 1);
  const weekend = nextWeekendISO(today);
  const nextMon = nextMondayISO(today);

  const presets = [
    ...(currentDueDate !== today
      ? [{ key: 'today', tone: 'today', label: t.presetToday, iso: today, color: '#058527', hoverBg: '#eefbf2', icon: <TodayDotIcon /> }]
      : []),
    { key: 'tomorrow', tone: 'tomorrow', label: t.presetTomorrow, iso: tomorrow, color: '#e06b00', hoverBg: '#fff7ed', icon: <SunIcon /> },
    { key: 'weekend', tone: 'weekend', label: t.presetWeekend, iso: weekend, color: '#246fe0', hoverBg: '#eff6ff', icon: <CouchIcon /> },
    { key: 'next-mon', tone: 'next-mon', label: t.presetNextMonday, iso: nextMon, color: '#692fc2', hoverBg: '#f5f3ff', icon: <BriefcaseIcon /> },
  ];

  const monthLabel = useMemo(
    () => formatMonthYear(viewYear, viewMonth, lang),
    [viewYear, viewMonth, lang],
  );

  const cells = useMemo(() => {
    const firstDow = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay(); // 0=Sun..6=Sat
    const leadingBlanks = (firstDow + 6) % 7; // Monday=0..Sunday=6
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const items: Array<{ iso: string; day: number } | null> = [];
    for (let i = 0; i < leadingBlanks; i++) items.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      items.push({ iso: formatISO(viewYear, viewMonth, d), day: d });
    }
    return items;
  }, [viewYear, viewMonth]);

  function stepMonth(delta: number) {
    const dt = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(dt.getUTCFullYear());
    setViewMonth(dt.getUTCMonth());
  }

  const popW = 240;
  const popH = 264;
  const style: React.CSSProperties =
    typeof window !== 'undefined' && anchorRect.width > 0
      ? {
          position: 'fixed',
          left: clamp(anchorRect.right - popW, 8, Math.max(8, window.innerWidth - popW - 8)),
          top:
            anchorRect.bottom + 4 + popH <= window.innerHeight - 8
              ? anchorRect.bottom + 4
              : Math.max(8, anchorRect.top - popH - 4),
          width: popW,
        }
      : { position: 'fixed', left: 60, top: 60, width: popW };

  return (
    <div
      ref={popRef}
      className="resched-pop no-print"
      role="dialog"
      aria-label={t.rescheduleDialogAria}
      style={style}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="resched-pop__presets">
        {presets.map((p) => {
          const wd = weekdayShortISO(p.iso, lang);
          return (
            <button
              key={p.key}
              type="button"
              className={`resched-pop__sym-btn resched-pop__sym-btn--${p.tone}`}
              style={{ '--sym-color': p.color, '--sym-bg': p.hoverBg } as React.CSSProperties}
              aria-label={`${p.label} (${wd} ${p.iso})`}
              title={formatPresetTooltip(p.label, p.iso, lang)}
              onMouseEnter={() => setHoveredPreset({ iso: p.iso, color: p.color })}
              onMouseLeave={() => setHoveredPreset((cur) => (cur?.iso === p.iso ? null : cur))}
              onFocus={() => setHoveredPreset({ iso: p.iso, color: p.color })}
              onBlur={() => setHoveredPreset((cur) => (cur?.iso === p.iso ? null : cur))}
              onClick={() => onSelectDate(p.iso)}
            >
              <span className="resched-pop__sym-icon">{p.icon}</span>
              <span className="resched-pop__wd" aria-hidden="true">{wd}</span>
            </button>
          );
        })}
        <button
          type="button"
          className="resched-pop__sym-btn resched-pop__sym-btn--muted"
          style={{ '--sym-color': '#71717a', '--sym-bg': '#f4f4f5' } as React.CSSProperties}
          aria-label={t.presetNoDate}
          title={t.presetNoDateTitle}
          onClick={() => onSelectDate(null)}
        >
          <span className="resched-pop__sym-icon resched-pop__sym-icon--center"><NoDateIcon /></span>
        </button>
      </div>

      <div className="resched-pop__cal-head">
        <button type="button" className="resched-pop__nav" aria-label={t.prevMonth} onClick={() => stepMonth(-1)}>◀</button>
        <span className="resched-pop__month">{monthLabel}</span>
        <button type="button" className="resched-pop__nav" aria-label={t.nextMonth} onClick={() => stepMonth(1)}>▶</button>
      </div>

      <div className="resched-pop__grid">
        {WEEKDAY_HEADERS[lang].map((w) => (
          <div key={w} className="resched-pop__dow">{w}</div>
        ))}
        {cells.map((c, idx) => {
          if (!c) return <div key={`b-${idx}`} />;
          const isPreview = hoveredPreset?.iso === c.iso && c.iso !== today;
          return (
            <button
              key={c.iso}
              type="button"
              aria-label={t.scheduleForDateAria(c.iso)}
              className={`resched-pop__day${c.iso === today ? ' is-today' : ''}${isPreview ? ' is-preview' : ''}`}
              style={isPreview && hoveredPreset ? ({ '--preview-color': hoveredPreset.color } as React.CSSProperties) : undefined}
              onClick={() => onSelectDate(c.iso)}
            >
              {c.day}
            </button>
          );
        })}
      </div>
    </div>
  );
}
