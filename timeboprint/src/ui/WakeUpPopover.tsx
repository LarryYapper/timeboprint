import { useEffect, useMemo, useRef, useState } from 'react';
import {
  defaultWakeUpMinutes,
  replanWakeUp,
  type WakeUpBlockAction,
  type WakeUpTriageItem,
  type WakeUpTriageReason,
} from '../core/replanWakeUp';
import { clamp, snapMinutes } from '../core/time';
import { formatDurationHuman, formatMinHHMM } from '../core/wellbeing';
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
  const { lang, t } = useT();
  const doc = usePlanner((s) => s.doc);
  const secretsStatus = usePlanner((s) => s.secretsStatus);
  const replanFromWakeUp = usePlanner((s) => s.replanFromWakeUp);

  const [open, setOpen] = useState(false);
  const [wakeMin, setWakeMin] = useState(() => defaultWakeUpMinutes());
  const [overrides, setOverrides] = useState<Record<string, WakeUpBlockAction>>({});
  const [skipDaytimeMedia, setSkipDaytimeMedia] = useState(false);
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
    () =>
      open && doc
        ? replanWakeUp(doc, wakeMin, {
            applyTriageCuts: true,
            overrides,
            skipDaytimeMedia,
          })
        : null,
    [open, doc, wakeMin, overrides, skipDaytimeMedia],
  );

  if (!doc) return null;

  const todoistSyncCount = preview
    ? preview.changes.filter((c) => c.source === 'todoist').length
    : 0;
  const routineChanges = preview
    ? preview.changes.filter((c) => c.source === 'skeleton')
    : [];
  const cutItems = preview ? preview.triage.filter((item) => item.action !== 'keep') : [];
  const keptItems = preview ? preview.triage.filter((item) => item.action === 'keep') : [];
  const hasOverrides = Object.keys(overrides).length > 0;

  function toggleOpen() {
    if (open) {
      setOpen(false);
      return;
    }
    setWakeMin(clamp(defaultWakeUpMinutes(), dayStart, maxWake));
    setOverrides({});
    setSkipDaytimeMedia(false);
    setOpen(true);
  }

  function stepWake(deltaMin: number) {
    setWakeMin((cur) => clamp(snapMinutes(cur + deltaMin, STEP_MIN), dayStart, maxWake));
  }

  function setItemAction(item: WakeUpTriageItem, nextAction: WakeUpBlockAction) {
    setOverrides((prev) => ({
      ...prev,
      [item.blockId]: nextAction,
    }));
  }

  function reasonLabel(reason: WakeUpTriageReason, spilled?: boolean): string | null {
    if (spilled) return t.wakeUpReasonEveningSpill;
    switch (reason) {
      case 'heavy_low_priority_cut':
        return t.wakeUpReasonHeavyCut;
      case 'low_priority_cut':
        return t.wakeUpReasonLowCut;
      case 'media_skipped':
        return t.wakeUpReasonMediaSkipped;
      case 'user_cut':
        return t.wakeUpReasonUserCut;
      case 'pinned':
        return t.wakeUpReasonPinned;
      case 'recurring':
        return t.wakeUpReasonRecurring;
      case 'quick_win':
        return t.wakeUpReasonQuickWin;
      case 'high_priority':
        return t.wakeUpReasonHighPriority;
      default:
        return null;
    }
  }

  function renderTriageRow(item: WakeUpTriageItem) {
    const isCut = item.action !== 'keep';
    const note = reasonLabel(item.reason, item.spilledToEvening);
    const timeMoved =
      !isCut
      && item.newStartMin != null
      && item.newEndMin != null
      && (item.newStartMin !== item.oldStartMin || item.newEndMin !== item.oldEndMin);

    return (
      <div
        key={item.blockId}
        className={`wakeup-item${isCut || item.spilledToEvening ? ' is-overflow' : ''}`}
      >
        <div className="wakeup-item__main">
          <div className="wakeup-item__name">
            {item.isMedia ? (
              <span className="wakeup-prio wakeup-prio--media">TV</span>
            ) : item.priority ? (
              <span className={`wakeup-prio wakeup-prio--${item.priority}`}>P{item.priority}</span>
            ) : null}
            <span className="wakeup-item__label" title={item.label}>
              {item.label}
            </span>
          </div>
          <div className="wakeup-item__meta">
            <span>{formatDurationHuman(item.durationMin, lang)}</span>
            {timeMoved && item.newStartMin != null && item.newEndMin != null ? (
              <span>
                {formatMinHHMM(item.oldStartMin)} → <strong>{formatMinHHMM(item.newStartMin)}–{formatMinHHMM(item.newEndMin)}</strong>
              </span>
            ) : !isCut && item.newStartMin != null && item.newEndMin != null ? (
              <span>
                {formatMinHHMM(item.newStartMin)}–{formatMinHHMM(item.newEndMin)}
              </span>
            ) : null}
            {note && <span>· {note}</span>}
          </div>
        </div>

        <div className="wakeup-seg" role="group" aria-label={item.label}>
          <button
            type="button"
            className={`wakeup-seg__btn${item.action === 'keep' ? ' is-active' : ''}`}
            onClick={() => setItemAction(item, 'keep')}
          >
            {t.wakeUpActionKeep}
          </button>
          {!item.isRecurring && !item.isBreakOrMeal && !item.isMedia && (
            <button
              type="button"
              className={`wakeup-seg__btn${item.action === 'tomorrow' ? ' is-active--tomorrow' : ''}`}
              onClick={() => setItemAction(item, 'tomorrow')}
            >
              {t.wakeUpActionTomorrow}
            </button>
          )}
          <button
            type="button"
            className={`wakeup-seg__btn${item.action === 'unschedule' ? ' is-active--unschedule' : ''}`}
            onClick={() => setItemAction(item, 'unschedule')}
          >
            {t.wakeUpActionSidebar}
          </button>
        </div>
      </div>
    );
  }

  const cap = preview?.capacity;
  const fillPct =
    cap && cap.daytimeAvailableMin > 0
      ? Math.min(100, Math.round((cap.keptMin / cap.daytimeAvailableMin) * 100))
      : 0;
  const isOver = Boolean(cap && cap.keptMin > cap.daytimeAvailableMin);
  const isTight = Boolean(cap && !isOver && fillPct >= 90);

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
            {hasOverrides && (
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => setOverrides({})}
              >
                {t.wakeUpResetOverrides}
              </button>
            )}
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

          {cap && preview.triage.length > 0 && (
            <div className="wakeup-capacity">
              <div className="wakeup-capacity__row">
                <span className="wakeup-capacity__text">
                  {t.wakeUpCapacityLabel(
                    formatDurationHuman(cap.keptMin, lang),
                    formatDurationHuman(cap.daytimeAvailableMin, lang),
                  )}
                </span>
                {cap.daytimeMediaMin > 0 && (
                  <button
                    type="button"
                    className={`wakeup-media-toggle${skipDaytimeMedia ? ' is-on' : ''}`}
                    onClick={() => setSkipDaytimeMedia((v) => !v)}
                  >
                    {t.wakeUpSkipMediaBtn(formatDurationHuman(cap.daytimeMediaMin, lang))}
                  </button>
                )}
              </div>
              <div className="wakeup-capacity__bar">
                <div
                  className={`wakeup-capacity__fill${isOver ? ' is-over' : isTight ? ' is-tight' : ''}`}
                  style={{ width: `${fillPct}%` }}
                />
              </div>
            </div>
          )}

          {preview.changes.length === 0 && preview.triage.length === 0 ? (
            <div className="wakeup-pop__empty">{t.wakeUpNoChanges}</div>
          ) : (
            <div className="wakeup-scroll">
              {routineChanges.length > 0 && (
                <>
                  <div className="wakeup-section-label">{t.wakeUpRoutinesHeading}</div>
                  <div className="wakeup-list">
                    {routineChanges.map((c) => (
                      <div key={c.blockId} className="wakeup-item">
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
                            {formatMinHHMM(c.newStartMin)}–{formatMinHHMM(c.newEndMin)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {cutItems.length > 0 && (
                <>
                  <div className="wakeup-section-label wakeup-section-label--cut">
                    {t.wakeUpCutHeading(
                      cutItems.length,
                      formatDurationHuman(cap?.cutMin ?? 0, lang),
                    )}
                  </div>
                  <div className="wakeup-list">{cutItems.map(renderTriageRow)}</div>
                </>
              )}

              {keptItems.length > 0 && (
                <>
                  <div className="wakeup-section-label">
                    {t.wakeUpKeptHeading(
                      keptItems.length,
                      formatDurationHuman(cap?.keptMin ?? 0, lang),
                    )}
                  </div>
                  <div className="wakeup-list">{keptItems.map(renderTriageRow)}</div>
                </>
              )}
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
                replanFromWakeUp(wakeMin, { overrides, skipDaytimeMedia });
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
