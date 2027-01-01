import { useState } from 'react';
import type { Block } from '../core/model';
import { labelBoxes, mergesRows, minutesFromPoint, type Segment } from '../core/layout';
import { readableInk } from '../core/colors';
import { plainTaskLabel } from '../core/taskText';
import { SNAP } from '../core/time';
import { useT } from '../i18n';
import { usePlanner } from '../store/usePlanner';
import { openTodoistTask } from './openInTodoist';
import { PromoteTodoistPopover } from './PromoteTodoistPopover';
import { ReschedulePopover } from './ReschedulePopover';
import {
  CheckIcon,
  EditIcon,
  HideIcon,
  PaperclipIcon,
  ScheduleIcon,
  TomorrowIcon,
  TrashIcon,
  UnscheduleIcon,
} from './TaskIcons';
import { TaskTitle } from './TaskTitle';

interface Props {
  block: Block;
  segments: Segment[];
  startHour: number;
  endHour: number;
  rowH: number;
  refNumber?: number;
}

type Edge = 'move' | 'start' | 'end';

function selectedBoxShadow(
  mergeTop: boolean,
  mergeBottom: boolean,
  mergeLeft: boolean,
  mergeRight: boolean,
): string {
  const parts: string[] = [];
  if (!mergeLeft) {
    parts.push('inset 1.5px 0 0 #111111', 'inset 2.5px 0 0 rgba(255, 255, 255, 0.9)');
  }
  if (!mergeRight) {
    parts.push('inset -1.5px 0 0 #111111', 'inset -2.5px 0 0 rgba(255, 255, 255, 0.9)');
  }
  if (!mergeTop) {
    parts.push('inset 0 1.5px 0 #111111', 'inset 0 2.5px 0 rgba(255, 255, 255, 0.9)');
  }
  if (!mergeBottom) {
    parts.push('inset 0 -1.5px 0 #111111', 'inset 0 -2.5px 0 rgba(255, 255, 255, 0.9)');
  }
  parts.push('0 3px 10px rgba(0, 0, 0, 0.14)');
  return parts.join(', ');
}

export function BlockView({ block, segments, startHour, endHour, rowH, refNumber }: Props) {
  const { lang, t } = useT();
  const color = usePlanner((s) => s.colorMap[block.id] ?? block.color);
  const docDate = usePlanner((s) => s.doc?.date ?? null);
  const selected = usePlanner((s) => s.selectedId === block.id);
  const select = usePlanner((s) => s.select);
  const move = usePlanner((s) => s.move);
  const resize = usePlanner((s) => s.resize);
  const edit = usePlanner((s) => s.edit);
  const remove = usePlanner((s) => s.remove);
  const promoteToTodoist = usePlanner((s) => s.promoteBlockToTodoist);
  const completeTodoist = usePlanner((s) => s.completeTodoistTask);
  const unschedule = usePlanner((s) => s.unscheduleTodoistBlock);
  const deferTask = usePlanner((s) => s.deferTodoistTask);
  const hideTodoist = usePlanner((s) => s.hideTodoistTaskForDay);
  const hideCalendar = usePlanner((s) => s.hideCalendarEventForDay);
  const deleteTodoist = usePlanner((s) => s.deleteTodoistTaskPermanently);
  const hasToken = usePlanner((s) => s.secretsStatus.hasTodoistToken);
  const todoistProjects = usePlanner((s) => s.todoistProjects);
  const todoistOpenTarget = usePlanner((s) => s.settings.todoistOpenTarget);
  const onAirServerUrl = usePlanner((s) => s.secretsStatus.onAirServerUrl);
  const onAirRemoteUrl = usePlanner((s) => s.secretsStatus.onAirRemoteUrl);
  const tvShows = usePlanner((s) => s.settings.tvShows);
  const books = usePlanner((s) => s.settings.books);
  const syncState = usePlanner((s) => (block.sourceId ? s.taskSyncStatus[block.sourceId] : undefined));

  const resolvedCoverUrl = (() => {
    if (block.coverUrl) return block.coverUrl;
    if (block.sourceId?.startsWith('tv:')) {
      const showId = block.sourceId.slice(3).split(':')[0];
      const show = tvShows?.find((s) => s.id === showId);
      if (show?.posterPath) {
        return `/api/tmdb/poster?path=${encodeURIComponent(show.posterPath)}`;
      }
    }
    if (block.sourceId?.startsWith('book:')) {
      const bookId = block.sourceId.slice(5);
      const book = books?.find((b) => b.id === bookId);
      if (book?.coverUrl) return book.coverUrl;
    }
    return undefined;
  })();

  const [rescheduleAnchor, setRescheduleAnchor] = useState<DOMRect | null>(null);
  const [promoteAnchor, setPromoteAnchor] = useState<DOMRect | null>(null);
  const [touchDragging, setTouchDragging] = useState(false);

  const isCalendar = block.source === 'calendar';
  const isTodoist = block.source === 'todoist';
  const isManual = block.source === 'manual';
  const isCompleted = Boolean(block.completed);
  const isTentative = Boolean(block.tentative);
  const jellyfinPlayUrl = (() => {
    const base = (onAirServerUrl || onAirRemoteUrl || '').trim().replace(/\/+$/, '');
    if (!base) return null;
    const sidMatch = (block.sourceId ?? '').match(/^(?:tv|movie):onair:([A-Za-z0-9-]+)(?::|$)/);
    const coverMatch = (block.coverUrl ?? '').match(/[?&]itemId=([A-Za-z0-9-]+)/);
    const itemId = sidMatch?.[1] ?? coverMatch?.[1];
    return itemId ? `${base}/web/index.html#!/details?id=${encodeURIComponent(itemId)}` : null;
  })();
  const ink = isCalendar ? 'var(--ink)' : readableInk(color);
  const hourCount = Math.max(1, endHour - startHour + 1);

  function fmtMin(m: number): string {
    const h = Math.floor(m / 60);
    const mm = Math.floor(m % 60);
    return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  function liveRowHeight(rect: DOMRect): number {
    return rect.height > 0 ? rect.height / hourCount : rowH;
  }

  function startDrag(edge: Edge, e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest('a')) return;
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;
    let didDrag = false;

    // On touch devices: preserve smooth vertical scrolling (pan-y), tap selects,
    // and long-press (280ms) activates live drag-to-move with haptic feedback.
    if (e.pointerType === 'touch') {
      if (edge !== 'move') return;
      let moved = false;
      let dragging = false;
      let grabOffsetMin = 0;

      const longPressTimer = !isCalendar
        ? window.setTimeout(() => {
            if (moved) return;
            dragging = true;
            didDrag = true;
            setTouchDragging(true);
            if (selected) select(null);
            try {
              navigator.vibrate?.(18);
            } catch {
              // Ignore unsupported vibration API
            }
            const layer = document.querySelector('.blocks');
            const initialRect = layer?.getBoundingClientRect();
            const downMin = initialRect
              ? minutesFromPoint(startX, startY, initialRect, startHour, endHour, liveRowHeight(initialRect))
              : block.startMin;
            grabOffsetMin = downMin - block.startMin;
          }, 280)
        : null;

      function applyTouchDrag(clientX: number, clientY: number) {
        const activeLayer = document.querySelector('.blocks');
        if (!activeLayer) return;
        const rect = activeLayer.getBoundingClientRect();
        const pointerMin = minutesFromPoint(clientX, clientY, rect, startHour, endHour, liveRowHeight(rect));
        move(block.id, { startMin: pointerMin - grabOffsetMin });
      }

      function onMoveTouch(ev: PointerEvent) {
        if (dragging) {
          applyTouchDrag(ev.clientX, ev.clientY);
          return;
        }
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 10) {
          moved = true;
          if (longPressTimer != null) window.clearTimeout(longPressTimer);
        }
      }

      function onRawTouchMove(ev: TouchEvent) {
        if (!dragging) return;
        ev.preventDefault();
        const touch = ev.touches[0];
        if (touch) applyTouchDrag(touch.clientX, touch.clientY);
      }

      function cleanupTouch() {
        if (longPressTimer != null) window.clearTimeout(longPressTimer);
        if (dragging) setTouchDragging(false);
        window.removeEventListener('pointermove', onMoveTouch);
        window.removeEventListener('touchmove', onRawTouchMove);
        window.removeEventListener('pointerup', onUpTouch);
        window.removeEventListener('pointercancel', cleanupTouch);
      }

      function onUpTouch(ev: PointerEvent) {
        const wasDragging = dragging;
        cleanupTouch();
        if (!wasDragging && !moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) <= 10) {
          select(selected ? null : block.id);
        }
      }

      window.addEventListener('pointermove', onMoveTouch);
      window.addEventListener('touchmove', onRawTouchMove, { passive: false });
      window.addEventListener('pointerup', onUpTouch);
      window.addEventListener('pointercancel', cleanupTouch);
      return;
    }

    e.preventDefault();

    if (isCalendar) {
      function onUpCal(ev: PointerEvent) {
        window.removeEventListener('pointerup', onUpCal);
        window.removeEventListener('pointercancel', onUpCal);
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) {
          select(selected ? null : block.id);
        }
      }
      window.addEventListener('pointerup', onUpCal);
      window.addEventListener('pointercancel', onUpCal);
      return;
    }

    const layer = document.querySelector('.blocks');
    const initialRect = layer?.getBoundingClientRect();
    const downMin = initialRect
      ? minutesFromPoint(e.clientX, e.clientY, initialRect, startHour, endHour, liveRowHeight(initialRect))
      : block.startMin;
    const grabOffsetMin = downMin - block.startMin;

    function onMove(ev: PointerEvent) {
      if (!didDrag && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
      if (!didDrag) {
        didDrag = true;
        if (selected) select(null);
      }
      const activeLayer = document.querySelector('.blocks');
      if (!activeLayer) return;
      const rect = activeLayer.getBoundingClientRect();
      const pointerMin = minutesFromPoint(ev.clientX, ev.clientY, rect, startHour, endHour, liveRowHeight(rect));
      if (edge === 'move') {
        move(block.id, { startMin: pointerMin - grabOffsetMin });
      } else if (edge === 'start') {
        resize(block.id, { startMin: pointerMin });
      } else {
        resize(block.id, { endMin: pointerMin + SNAP });
      }
    }
    function cleanup() {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    }
    function onUp() {
      cleanup();
      if (!didDrag && edge === 'move') {
        select(selected ? null : block.id);
      }
    }
    function onCancel() {
      cleanup();
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  const GAP = 1.5;
  const OVERLAP = 1.5;
  const byRow = new Map<number, Segment[]>();
  for (const s of segments) {
    const arr = byRow.get(s.rowIndex);
    if (arr) arr.push(s);
    else byRow.set(s.rowIndex, [s]);
  }

  const boxes = labelBoxes(segments, 1);
  const firstSeg = segments.length > 0
    ? [...segments].sort((a, z) => a.rowIndex - z.rowIndex || a.leftPct - z.leftPct)[0]
    : null;

  const barStyle: React.CSSProperties | undefined = firstSeg
    ? (() => {
        const hUnit = 1 / firstSeg.laneCount;
        const baseUnit = firstSeg.rowIndex + firstSeg.lane * hUnit;
        const placeBelow = firstSeg.rowIndex === 0;
        const posY = placeBelow
          ? { top: `calc(var(--row-h) * ${baseUnit + hUnit} + 5px)` }
          : { bottom: `calc(100% - var(--row-h) * ${baseUnit} + 5px)` };
        const posX = firstSeg.leftPct >= 50
          ? { right: `${Math.max(0, 100 - (firstSeg.leftPct + firstSeg.widthPct))}%` }
          : { left: `${firstSeg.leftPct}%` };
        return { ...posY, ...posX };
      })()
    : undefined;

  return (
    <>
      {segments.map((s, i) => {
        const hUnit = 1 / s.laneCount;
        const baseUnit = s.rowIndex + s.lane * hUnit;
        const rowSegs = byRow.get(s.rowIndex) ?? [];
        const leftNeighbor = rowSegs.find((o) => o !== s && Math.abs((o.leftPct + o.widthPct) - s.leftPct) < 1e-6);
        const rightNeighbor = rowSegs.find((o) => o !== s && Math.abs((s.leftPct + s.widthPct) - o.leftPct) < 1e-6);
        const mergeTop = (byRow.get(s.rowIndex - 1) ?? []).some((above) => mergesRows(above, s));
        const mergeBottom = (byRow.get(s.rowIndex + 1) ?? []).some((below) => mergesRows(s, below));
        const mergeLeft = !!leftNeighbor;
        const mergeRight = !!rightNeighbor;
        const hideLeftPrintBorder = !!leftNeighbor && leftNeighbor.laneCount <= s.laneCount;
        const thinLeftPrintBorder = !!leftNeighbor && leftNeighbor.laneCount > s.laneCount;
        const hideRightPrintBorder = !!rightNeighbor && rightNeighbor.laneCount < s.laneCount;

        const topOffset = mergeTop ? -OVERLAP : GAP;
        const botOffset = mergeBottom ? -OVERLAP : GAP;
        const leftOffset = mergeLeft ? -0.5 : GAP;
        const rightOffset = mergeRight ? -0.5 : GAP;
        const topExpr = `calc(var(--row-h) * ${baseUnit} + ${topOffset}px)`;
        const heightExpr = `calc(var(--row-h) * ${hUnit} - ${topOffset + botOffset}px)`;
        const leftExpr = `calc(${s.leftPct}% + ${leftOffset}px)`;
        const widthExpr = `calc(${s.widthPct}% - ${leftOffset + rightOffset}px)`;
        const selectionShadow = selected ? selectedBoxShadow(mergeTop, mergeBottom, mergeLeft, mergeRight) : undefined;

        const segmentStyle: React.CSSProperties = isCalendar
          ? {
              position: 'absolute',
              top: topExpr,
              height: heightExpr,
              left: leftExpr,
              width: widthExpr,
              background: 'var(--cal-bg)',
              borderTop: mergeTop ? 'none' : '1px solid var(--cal-border)',
              borderRight: mergeRight ? 'none' : '1px solid var(--cal-border)',
              borderBottom: mergeBottom ? 'none' : '1px solid var(--cal-border)',
              borderLeft: mergeLeft ? 'none' : `4px solid ${color}`,
              overflow: 'hidden',
              boxSizing: 'border-box',
              boxShadow: selectionShadow,
              zIndex: selected ? 12 : undefined,
              '--print-color': color,
              '--cal-color': color,
            } as React.CSSProperties
          : {
              position: 'absolute',
              top: topExpr,
              height: heightExpr,
              left: leftExpr,
              width: widthExpr,
              background: color,
              overflow: 'hidden',
              boxSizing: 'border-box',
              cursor: 'move',
              boxShadow: selectionShadow,
              zIndex: selected ? 12 : undefined,
              '--print-color': color,
            } as React.CSSProperties;

        return (
          <div
            key={i}
            data-source={block.source}
            className={`block${isCalendar ? ' block--calendar' : ''}${resolvedCoverUrl ? ' block--book' : ''}${isCompleted ? ' block--completed' : ''}${isTentative ? ' block--tentative' : ''}${touchDragging ? ' block--dragging' : ''}${selected ? ' is-selected' : ''}${mergeTop ? ' block--mtop' : ''}${mergeBottom ? ' block--mbot' : ''}${hideLeftPrintBorder ? ' block--mleft' : ''}${thinLeftPrintBorder ? ' block--mleft-thin' : ''}${hideRightPrintBorder ? ' block--mright' : ''}`}
            onPointerDown={(e) => startDrag('move', e)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (isCalendar) return;
              if (isTodoist && block.sourceId) {
                openTodoistTask(block.sourceId, todoistOpenTarget);
                return;
              }
              const next = window.prompt(t.promptLabel, block.label);
              if (next != null && next.trim()) edit(block.id, { label: next.trim() });
            }}
            style={segmentStyle}
          >
            {s.isFirst && !selected && isCalendar && (
              <span className="block__cal-tag" title={block.calendarName}>CAL</span>
            )}

            {s.isFirst && !selected && isTodoist && (syncState === 'syncing' || syncState === 'error') && (
              <span className="block__meta" style={{ color: ink }}>
                {syncState === 'syncing' && <span className="dot dot--sync" title={t.syncingToTodoist} />}
                {syncState === 'error' && <span className="dot dot--err" title={t.todoistSyncFailed} />}
              </span>
            )}

            {!isCalendar && s.isFirst && (
              <div className="block__handle block__handle--start" onPointerDown={(e) => startDrag('start', e)} />
            )}
            {!isCalendar && s.isLast && (
              <div className="block__handle block__handle--end" onPointerDown={(e) => startDrag('end', e)} />
            )}
          </div>
        );
      })}

      {boxes.map((lb, idx) => (
        <div
          key={idx}
          data-source={block.source}
          className={`block__label-box${lb.width <= 12.5 + 0.01 ? ' block__label-box--narrow' : ''}${resolvedCoverUrl ? ' block__label-box--book' : ''}${isCompleted ? ' block__label-box--completed' : ''}${isTentative ? ' block__label-box--tentative' : ''}${selected ? ' is-selected' : ''}`}
          style={{
            position: 'absolute',
            top: `calc(var(--row-h) * ${lb.top})`,
            height: `calc(var(--row-h) * ${lb.height})`,
            left: `${lb.left}%`,
            width: `${lb.width}%`,
            zIndex: selected ? 13 : undefined,
          }}
        >
          {lb.isPrimary ? (
            <span className="block__label" style={{ color: ink }}>
              {resolvedCoverUrl && (
                <img
                  className="block__cover"
                  src={resolvedCoverUrl}
                  alt=""
                  draggable={false}
                />
              )}
              {isCompleted && (
                <span className="block__done-check" aria-hidden="true">✓</span>
              )}
              {isTentative && !isCompleted && (
                <span
                  className="block__tentative-badge"
                  title={lang === 'en' ? 'May not finish' : 'Možná nedokončím'}
                  aria-hidden="true"
                >
                  ◐
                </span>
              )}
              {isTodoist && block.sourceId && refNumber != null && (
                <span className="block__ref">#{refNumber}</span>
              )}
              {isTodoist && block.isRecurring && (
                <span className="block__rec" title={t.recurringProtected}>↻</span>
              )}
              <TaskTitle content={block.label} />
            </span>
          ) : (
            <span className="block__label block__label--cont" style={{ color: ink }}>
              ↳ {plainTaskLabel(block.label)}
            </span>
          )}
        </div>
      ))}

      {selected && barStyle && (
        <div
          className="block-bar no-print"
          style={barStyle}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {!isCalendar && (
            <div className="block-bar__move-row">
              <span className="block-bar__time">
                {fmtMin(block.startMin)}–{fmtMin(block.endMin)}
              </span>
              <div className="block-bar__nudge-group">
                <button
                  type="button"
                  className="block-bar__nudge"
                  aria-label="Move 1 hour earlier"
                  onClick={() => move(block.id, { startMin: block.startMin - 60 })}
                >
                  −1h
                </button>
                <button
                  type="button"
                  className="block-bar__nudge"
                  aria-label="Move 15 minutes earlier"
                  onClick={() => move(block.id, { startMin: block.startMin - 15 })}
                >
                  −15m
                </button>
                <button
                  type="button"
                  className="block-bar__nudge"
                  aria-label="Move 15 minutes later"
                  onClick={() => move(block.id, { startMin: block.startMin + 15 })}
                >
                  +15m
                </button>
                <button
                  type="button"
                  className="block-bar__nudge"
                  aria-label="Move 1 hour later"
                  onClick={() => move(block.id, { startMin: block.startMin + 60 })}
                >
                  +1h
                </button>
                <button
                  type="button"
                  className="block-bar__nudge"
                  aria-label="Shorten by 15 minutes"
                  onClick={() => resize(block.id, { endMin: block.endMin - 15 })}
                >
                  −
                </button>
                <button
                  type="button"
                  className="block-bar__nudge"
                  aria-label="Extend by 15 minutes"
                  onClick={() => resize(block.id, { endMin: block.endMin + 15 })}
                >
                  +
                </button>
              </div>
            </div>
          )}
          <div className="block-bar__actions">
            {jellyfinPlayUrl && (
              <a
                href={jellyfinPlayUrl}
                target="_blank"
                rel="noreferrer"
                className="block-bar__btn block-bar__btn--ok"
                style={{ textDecoration: 'none' }}
                onClick={() => {
                  const now = new Date();
                  const nowMin = now.getHours() * 60 + now.getMinutes();
                  const dur = Math.max(7.5, block.endMin - block.startMin);
                  const snapped = Math.round(nowMin / 7.5) * 7.5;
                  move(block.id, { startMin: Math.min(snapped, 1440 - dur) });
                }}
              >
                ▶ {lang === 'en' ? 'Play' : 'Přehrát'}
              </a>
            )}
            {!isCalendar && !isCompleted && (
              <button
                type="button"
                className={`block-bar__btn${isTentative ? ' block-bar__btn--active' : ''}`}
                title={lang === 'en' ? 'Mark as tentative / may not finish' : 'Označit jako možná nedokončím'}
                onClick={() => edit(block.id, { tentative: !isTentative })}
              >
                ◐ {lang === 'en' ? 'Maybe' : 'Možná'}
              </button>
            )}
            {isCalendar && (
              <button
                type="button"
                className="block-bar__btn"
                aria-label={t.hideAria(block.label)}
                title={t.hideFromSheetTitle}
                onClick={() => hideCalendar(block.id)}
              >
                <HideIcon /> {t.hideToday}
              </button>
            )}
            {isTodoist && block.sourceId && isCompleted && (
              <>
                <span className="block-bar__done-badge">
                  <CheckIcon /> {t.doneBtn}
                </span>
                <button
                  type="button"
                  className="block-bar__btn"
                  aria-label={t.openTodoistAria(block.label)}
                  title={t.openInTodoistTitle}
                  onClick={() => openTodoistTask(block.sourceId!, todoistOpenTarget)}
                >
                  <PaperclipIcon />
                </button>
                <button
                  type="button"
                  className="block-bar__btn block-bar__btn--danger"
                  aria-label={t.deleteAria(block.label)}
                  title={t.deleteBlockTitle}
                  onClick={() => remove(block.id)}
                >
                  <TrashIcon /> {t.deleteBtn}
                </button>
              </>
            )}
            {isTodoist && block.sourceId && !isCompleted && (
              <>
                <button
                  type="button"
                  className="block-bar__btn block-bar__btn--ok"
                  aria-label={t.completeAria(block.label)}
                  title={t.completeInTodoistTitle}
                  onClick={() => void completeTodoist(block.sourceId!)}
                >
                  <CheckIcon /> {t.doneBtn}
                </button>
                <button
                  type="button"
                  className="block-bar__btn"
                  aria-label={t.openTodoistAria(block.label)}
                  title={t.openInTodoistTitle}
                  onClick={() => openTodoistTask(block.sourceId!, todoistOpenTarget)}
                >
                  <PaperclipIcon />
                </button>
                <button
                  type="button"
                  className="block-bar__btn"
                  aria-label={t.unscheduleAria(block.label)}
                  title={t.returnToSidebarTitle}
                  onClick={() => unschedule(block.id)}
                >
                  <UnscheduleIcon />
                </button>
                <button
                  type="button"
                  className="block-bar__btn"
                  aria-label={t.rescheduleAria(block.label)}
                  title={t.rescheduleDueTitle}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setRescheduleAnchor((cur) => (cur ? null : rect));
                  }}
                >
                  <TomorrowIcon />
                </button>
                <button
                  type="button"
                  className="block-bar__btn"
                  aria-label={t.hideAria(block.label)}
                  title={t.hideBlockTitle}
                  onClick={() => hideTodoist(block.sourceId!)}
                >
                  <HideIcon />
                </button>
                {hasToken && (
                  <button
                    type="button"
                    className="block-bar__btn block-bar__btn--danger"
                    aria-label={t.deleteTodoistAria(block.label)}
                    title={t.deleteInTodoistTitle}
                    onClick={() => void deleteTodoist(block.sourceId!)}
                  >
                    <TrashIcon />
                  </button>
                )}
              </>
            )}
            {!isCalendar && !isTodoist && (
              <>
                {isManual && hasToken && (
                  <button
                    type="button"
                    className="block-bar__btn block-bar__btn--ok"
                    aria-label={t.addTodoistAria(block.label)}
                    title={t.addToTodoistTitle}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      setPromoteAnchor((cur) => (cur ? null : rect));
                    }}
                  >
                    <ScheduleIcon /> {t.todoistBtn}
                  </button>
                )}
                <button
                  type="button"
                  className="block-bar__btn"
                  aria-label={t.renameAria(block.label)}
                  title={t.renameBlockTitle}
                  onClick={() => {
                    const next = window.prompt(t.promptLabel, block.label);
                    if (next != null && next.trim()) edit(block.id, { label: next.trim() });
                  }}
                >
                  <EditIcon /> {t.renameBtn}
                </button>
                <button
                  type="button"
                  className="block-bar__btn block-bar__btn--danger"
                  aria-label={t.deleteAria(block.label)}
                  title={t.deleteBlockTitle}
                  onClick={() => remove(block.id)}
                >
                  <TrashIcon /> {t.deleteBtn}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {selected && rescheduleAnchor && isTodoist && block.sourceId && (
        <ReschedulePopover
          currentDueDate={docDate}
          anchorRect={rescheduleAnchor}
          onClose={() => setRescheduleAnchor(null)}
          onSelectDate={(date) => {
            setRescheduleAnchor(null);
            deferTask(block.sourceId!, date);
          }}
        />
      )}

      {selected && promoteAnchor && isManual && hasToken && (
        <PromoteTodoistPopover
          label={block.label}
          projects={todoistProjects}
          anchorRect={promoteAnchor}
          onClose={() => setPromoteAnchor(null)}
          onSubmit={(opts) => promoteToTodoist(block.id, opts)}
        />
      )}
    </>
  );
}
