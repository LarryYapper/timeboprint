import { useEffect, useMemo, useRef, useState } from 'react';
import { defaultWakeUpMinutes, replanWakeUp } from '../core/replanWakeUp';
import { clamp, snapMinutes } from '../core/time';
import { formatMinHHMM } from '../core/wellbeing';
import { useT } from '../i18n';
import { usePlanner } from '../store/usePlanner';
import { SunriseIcon } from './TaskIcons';

const STEP_MIN = 15;

function parseTimeInput(value: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return snapMinutes(hh * 60 + mm, STEP_MIN);
}

export function WakeUpPopover() {
  const { t } = useT();
  const doc = usePlanner((s) => s.doc);
  const secretsStatus = usePlanner((s) => s.secretsStatus);
  const replanFromWakeUp = usePlanner((s) => s.replanFromWakeUp);

  const [open, setOpen] = useState(false);
  const [wakeMin, setWakeMin] = useState(() => defaultWakeUpMinutes());
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDocPointerDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const dayStart = doc ? doc.startHour * 60 : 0;
  const dayEnd = doc ? (doc.endHour + 1) * 60 : 1440;
  const maxWake = Math.max(dayStart, dayEnd - 30);

  const preview = useMemo(
    () => (open && doc ? replanWakeUp(doc, wakeMin, { unscheduleOverflowTodoist: true }) : null),
    [open, doc, wakeMin],
  );

  if (!doc) return null;

  const todoistSyncCount = preview
    ? preview.changes.filter((c) => c.source === 'todoist').length
    : 0;

  function toggleOpen() {
    if (open) {
      setOpen(false);
      return;
    }
    setWakeMin(clamp(defaultWakeUpMinutes(), dayStart, maxWake));
    setOpen(true);
  }

  function stepWake(deltaMin: number) {
    setWakeMin((cur) => clamp(snapMinutes(cur + deltaMin, STEP_MIN), dayStart, maxWake));
  }

  return (
    <div className="wakeup-wrap no-print" ref={wrapRef}>
      <button
        type="button"
        className="btn toolbar-icon-btn"
        aria-expanded={open}
        aria-label={t.wakeUpBtn}
        title={t.wakeUpBtn}
        onClick={toggleOpen}
      >
        <SunriseIcon />
      </button>

      {open && preview && (
        <div className="wakeup-pop" role="dialog" aria-label={t.wakeUpTitle}>
          <div className="wakeup-pop__head">
            <span className="wakeup-pop__title">{t.wakeUpTitle}</span>
          </div>

          <div className="wakeup-pop__time-row">
            <label className="wakeup-pop__time-label" htmlFor="wakeup-time-input">
              {t.wakeUpTimeLabel}
            </label>
            <div className="wakeup-pop__stepper">
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => stepWake(-STEP_MIN)}
                disabled={wakeMin <= dayStart}
              >
                -15m
              </button>
              <input
                id="wakeup-time-input"
                type="time"
                step={900}
                className="wakeup-pop__time-input"
                aria-label={t.wakeUpTimeLabel}
                value={formatMinHHMM(wakeMin)}
                onChange={(e) => {
                  const parsed = parseTimeInput(e.target.value);
                  if (parsed != null) {
                    setWakeMin(clamp(parsed, dayStart, maxWake));
                  }
                }}
              />
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => stepWake(STEP_MIN)}
                disabled={wakeMin >= maxWake}
              >
                +15m
              </button>
            </div>
          </div>

          {preview.changes.length === 0 ? (
            <div className="wakeup-pop__empty">{t.wakeUpNoChanges}</div>
          ) : (
            <div className="wakeup-list">
              {preview.changes.map((c) => (
                <div
                  key={c.blockId}
                  className={`wakeup-item${c.overflowed ? ' is-overflow' : ''}`}
                >
                  <div className="wakeup-item__name">
                    <span className="wakeup-item__label">{c.label}</span>
                    {c.halved && <span className="wakeup-tag">{t.wakeUpHalvedTag}</span>}
                  </div>
                  <div className="wakeup-item__times">
                    <span className="wakeup-item__old">
                      {formatMinHHMM(c.oldStartMin)}–{formatMinHHMM(c.oldEndMin)}
                    </span>
                    <span aria-hidden="true">→</span>
                    <span className="wakeup-item__new">
                      {c.unscheduledToSidebar
                        ? 'Todoist'
                        : `${formatMinHHMM(c.newStartMin)}–${formatMinHHMM(c.newEndMin)}`}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {preview.overflowed.length > 0 && (
            <div className="wakeup-pop__note wakeup-pop__note--warn">
              {t.wakeUpOverflowNote(preview.overflowed.length)}
            </div>
          )}

          {secretsStatus.hasTodoistToken && todoistSyncCount > 0 && (
            <div className="wakeup-pop__note">{t.wakeUpTodoistHint(todoistSyncCount)}</div>
          )}

          <div className="wakeup-pop__foot">
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => setOpen(false)}
            >
              {t.cancel}
            </button>
            <button
              type="button"
              className="btn btn--sm btn--primary"
              disabled={preview.changes.length === 0}
              onClick={() => {
                replanFromWakeUp(wakeMin);
                setOpen(false);
              }}
            >
              {t.wakeUpConfirmBtn}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
