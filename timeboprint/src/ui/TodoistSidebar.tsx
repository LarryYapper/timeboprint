import { useState } from 'react';
import { formatMinutesHHMM } from '../../shared/date.ts';
import type { NormalizedTodoistTask, ReplanCutBlock } from '../../shared/types.ts';
import { minutesFromPoint } from '../core/layout';
import { groupSidebarTasks } from '../core/reconcile';
import { useT } from '../i18n';
import { todayISO, usePlanner } from '../store/usePlanner';
import { openTodoistTask } from './openInTodoist';
import { ProjectSelect } from './ProjectSelect';
import { ReschedulePopover } from './ReschedulePopover';
import {
  HideIcon,
  PaperclipIcon,
  ScheduleIcon,
  TomorrowIcon,
  TrashIcon,
  UnscheduleIcon,
} from './TaskIcons';
import { TaskTitle } from './TaskTitle';

function formatOverdueDDMM(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}.${m[2]}.`;
}

export function TodoistSidebar({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const { t } = useT();
  const doc = usePlanner((s) => s.doc);
  const tasks = usePlanner((s) => s.todoistTasks);
  const projects = usePlanner((s) => s.todoistProjects);
  const hasToken = usePlanner((s) => s.secretsStatus.hasTodoistToken);
  const todoistSyncing = usePlanner((s) => s.todoistSyncing);
  const todoistHasSynced = usePlanner((s) => s.todoistHasSynced);
  const syncTodoist = usePlanner((s) => s.syncTodoist);
  const taskSyncStatus = usePlanner((s) => s.taskSyncStatus);
  const scheduleTask = usePlanner((s) => s.scheduleTaskOnGrid);
  const unscheduleBlock = usePlanner((s) => s.unscheduleTodoistBlock);
  const deferTask = usePlanner((s) => s.deferTodoistTask);
  const hideTask = usePlanner((s) => s.hideTodoistTaskForDay);
  const unhideTask = usePlanner((s) => s.unhideTodoistTaskForDay);
  const completeTask = usePlanner((s) => s.completeTodoistTask);
  const deleteTask = usePlanner((s) => s.deleteTodoistTaskPermanently);
  const retryTaskSync = usePlanner((s) => s.retryTaskSync);
  const restoreReplanCut = usePlanner((s) => s.restoreReplanCutBlock);
  const dismissReplanCut = usePlanner((s) => s.dismissReplanCutBlock);
  const setDragPreview = usePlanner((s) => s.setDragPreview);
  const todoistOpenTarget = usePlanner((s) => s.settings.todoistOpenTarget);

  const [query, setQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [showOnGrid, setShowOnGrid] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [rescheduleState, setRescheduleState] = useState<{
    taskId: string;
    dueDate: string | null;
    anchorRect: DOMRect;
  } | null>(null);

  if (!doc) return null;

  const rawReplanCuts = doc.replanCutBlocks ?? [];
  const replanCutTodoistIds = new Set(
    rawReplanCuts
      .filter((c) => c.block.source === 'todoist' && c.block.sourceId)
      .map((c) => c.block.sourceId!),
  );
  const replanCuts = rawReplanCuts.filter((c) => {
    if (projectFilter && c.block.projectId !== projectFilter) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      const labelMatch = c.block.label.toLowerCase().includes(q);
      const projMatch = (c.block.projectName ?? '').toLowerCase().includes(q);
      if (!labelMatch && !projMatch) return false;
    }
    return true;
  });

  function onReplanCutPointerDown(item: ReplanCutBlock, e: React.PointerEvent) {
    if (e.pointerType === 'touch') return;
    if ((e.target as HTMLElement).closest('button, a')) return;
    e.preventDefault();
    const durMin = Math.max(15, item.block.endMin - item.block.startMin);
    const gridRect = () => document.querySelector('.blocks')?.getBoundingClientRect() ?? null;
    const inside = (ev: PointerEvent, r: DOMRect) =>
      ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    const rowHeight = (r: DOMRect) => r.height / Math.max(1, doc!.endHour - doc!.startHour + 1);

    function onMove(ev: PointerEvent) {
      const rect = gridRect();
      if (!rect || !inside(ev, rect)) {
        setDragPreview(null);
        return;
      }
      const startMin = minutesFromPoint(ev.clientX, ev.clientY, rect, doc!.startHour, doc!.endHour, rowHeight(rect));
      setDragPreview({ startMin, durMin });
    }
    function cleanup(ev?: PointerEvent) {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      setDragPreview(null);
      if (ev) {
        const rect = gridRect();
        if (rect && inside(ev, rect)) {
          const startMin = minutesFromPoint(ev.clientX, ev.clientY, rect, doc!.startHour, doc!.endHour, rowHeight(rect));
          restoreReplanCut(item.block.id, startMin);
        }
      }
    }
    function onUp(ev: PointerEvent) { cleanup(ev); }
    function onCancel() { cleanup(); }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  function renderReplanCutSection() {
    if (replanCuts.length === 0) return null;
    return (
      <div className="sidebar__section sidebar__section--replan">
        <div className="sidebar__sec-head sidebar__sec-head--replan">
          <span>{t.replanCutSection} ({replanCuts.length})</span>
          <button
            type="button"
            className="sidebar__sec-clear"
            onClick={() => dismissReplanCut()}
          >
            {t.replanCutClearBtn}
          </button>
        </div>
        <div className="sidebar__cards">
          {replanCuts.map((item) => {
            const b = item.block;
            const durMin = Math.round(b.endMin - b.startMin);
            return (
              <div
                key={b.id}
                className="task-card task-card--replan-cut"
                title={t.replanCutRestoreAria(b.label)}
                onPointerDown={(e) => onReplanCutPointerDown(item, e)}
              >
                <span
                  className="replan-cut-swatch"
                  style={{ background: b.color }}
                  aria-hidden="true"
                />
                <div className="task-card__body">
                  <div className="task-card__title"><TaskTitle content={b.label} /></div>
                  <div className="task-card__meta">
                    {b.priority != null && (
                      <span className={`wakeup-prio wakeup-prio--${b.priority}`}>P{b.priority}</span>
                    )}
                    <span className="task-card__tag">{durMin}m</span>
                    <span className={`task-card__tag${item.action === 'tomorrow' ? ' task-card__tag--tomorrow' : ''}`}>
                      {item.action === 'tomorrow' ? t.replanCutDeferredBadge : t.replanCutUnscheduledBadge}
                    </span>
                  </div>
                </div>
                <div
                  className="task-card__actions task-card__actions--always"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <div className="task-card__actions-row">
                    <button
                      type="button"
                      className="task-card__btn task-card__btn--primary"
                      aria-label={t.replanCutRestoreAria(b.label)}
                      title={t.replanCutRestoreAria(b.label)}
                      onClick={() => restoreReplanCut(b.id)}
                    >
                      <ScheduleIcon />
                    </button>
                    <button
                      type="button"
                      className="task-card__btn"
                      aria-label={t.replanCutDismissAria(b.label)}
                      title={t.replanCutDismissAria(b.label)}
                      onClick={() => dismissReplanCut(b.id)}
                    >
                      ✕
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (!hasToken) {
    return (
      <aside className="sidebar no-print" aria-label={t.sidebarPlanning}>
        <div className="sidebar__head">
          <span className="sidebar__title">{t.sidebarPlanning}</span>
        </div>
        {renderReplanCutSection()}
        <div className="sidebar__empty">
          <p style={{ margin: '0 0 10px' }}>{t.connectTodoistPrompt}</p>
          {onOpenSettings && (
            <button className="btn btn--primary btn--sm" onClick={onOpenSettings}>{t.openSettings}</button>
          )}
        </div>
      </aside>
    );
  }

  const groups = groupSidebarTasks(doc, tasks, todayISO());

  const matchesFilter = (t: NormalizedTodoistTask) => {
    if (projectFilter && t.projectId !== projectFilter) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      if (!t.content.toLowerCase().includes(q) && !t.projectName.toLowerCase().includes(q)) return false;
    }
    return true;
  };

  const overdue = groups.overdue.filter((tk) => !replanCutTodoistIds.has(tk.id) && matchesFilter(tk));
  const primary = groups.primary.filter((tk) => !replanCutTodoistIds.has(tk.id) && matchesFilter(tk));
  const carryOver = groups.carryOver.filter((tk) => !replanCutTodoistIds.has(tk.id) && matchesFilter(tk));
  const scheduled = groups.scheduled.filter((item) => matchesFilter(item.task));
  const hidden = groups.hidden.filter(matchesFilter);

  const totalPending = overdue.length + primary.length + carryOver.length;

  function onCardPointerDown(task: NormalizedTodoistTask, e: React.PointerEvent) {
    if (e.pointerType === 'touch') return;
    if ((e.target as HTMLElement).closest('button, a')) return;
    e.preventDefault();
    const durMin = task.durationMin ?? 15;
    const gridRect = () => document.querySelector('.blocks')?.getBoundingClientRect() ?? null;
    const inside = (ev: PointerEvent, r: DOMRect) =>
      ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    const rowHeight = (r: DOMRect) => r.height / Math.max(1, doc!.endHour - doc!.startHour + 1);

    function onMove(ev: PointerEvent) {
      const rect = gridRect();
      if (!rect || !inside(ev, rect)) {
        setDragPreview(null);
        return;
      }
      const startMin = minutesFromPoint(ev.clientX, ev.clientY, rect, doc!.startHour, doc!.endHour, rowHeight(rect));
      setDragPreview({ startMin, durMin });
    }
    function cleanup(ev?: PointerEvent) {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      setDragPreview(null);
      if (ev) {
        const rect = gridRect();
        if (rect && inside(ev, rect)) {
          const startMin = minutesFromPoint(ev.clientX, ev.clientY, rect, doc!.startHour, doc!.endHour, rowHeight(rect));
          scheduleTask(task.id, startMin);
        }
      }
    }
    function onUp(ev: PointerEvent) { cleanup(ev); }
    function onCancel() { cleanup(); }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  function renderTaskCard(task: NormalizedTodoistTask, opts?: { isOverdue?: boolean }) {
    return (
      <div
        key={task.id}
        className="task-card"
        title={`${t.scheduleOnGridTitle} · ${t.openInTodoistTitle}`}
        onPointerDown={(e) => onCardPointerDown(task, e)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          openTodoistTask(task.id, todoistOpenTarget);
        }}
      >
        <button
          type="button"
          className={`task-card__check task-card__check--${task.priority}`}
          aria-label={t.completeAria(task.content)}
          title={`${t.completeInTodoistTitle} (P${task.priority})`}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={() => void completeTask(task.id)}
        >
          <span className="task-card__check-icon" aria-hidden="true">✓</span>
        </button>

        <div className="task-card__body">
          <div className="task-card__title"><TaskTitle content={task.content} /></div>
          <div className="task-card__meta">
            <span className="task-card__proj">
              <span className="dot" style={{ background: task.projectColor }} />
              {task.projectName}
            </span>
            {task.durationMin != null && (
              <span className="task-card__tag" title={t.durationBadgeTitle}>{task.durationMin}m</span>
            )}
            {task.hasTime && task.dueTimeMin != null && (
              <span className="task-card__tag">{formatMinutesHHMM(task.dueTimeMin)}</span>
            )}
            {task.isRecurring && (
              <span className="task-card__tag" title={t.recurringBadgeTitle}>↻</span>
            )}
            {opts?.isOverdue && task.dueDate && (
              <span className="task-card__tag task-card__tag--overdue" title={task.dueDate}>
                {formatOverdueDDMM(task.dueDate)}
              </span>
            )}
          </div>
        </div>

        <div
          className="task-card__actions"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <div className="task-card__actions-row task-card__actions-row--primary">
            <button
              type="button"
              className="task-card__btn task-card__btn--primary"
              aria-label={t.scheduleAria(task.content)}
              title={t.scheduleOnGridTitle}
              onClick={() => scheduleTask(task.id)}
            >
              <ScheduleIcon />
            </button>
            <button
              type="button"
              className="task-card__btn task-card__btn--resched"
              aria-label={t.rescheduleAria(task.content)}
              title={t.rescheduleDueTitle}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setRescheduleState((cur) =>
                  cur?.taskId === task.id ? null : { taskId: task.id, dueDate: task.dueDate, anchorRect: rect },
                );
              }}
            >
              <TomorrowIcon />
            </button>
          </div>
          <div className="task-card__actions-row task-card__actions-row--secondary">
            <button
              type="button"
              className="task-card__btn"
              aria-label={t.openTodoistAria(task.content)}
              title={t.openInTodoistTitle}
              onClick={() => openTodoistTask(task.id, todoistOpenTarget)}
            >
              <PaperclipIcon />
            </button>
            <button
              type="button"
              className="task-card__btn"
              aria-label={t.hideAria(task.content)}
              title={t.hideBlockTitle}
              onClick={() => hideTask(task.id)}
            >
              <HideIcon />
            </button>
            <button
              type="button"
              className="task-card__btn task-card__btn--danger"
              aria-label={t.deleteTodoistAria(task.content)}
              title={t.deleteInTodoistTitle}
              onClick={() => void deleteTask(task.id)}
            >
              <TrashIcon />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const modeHeading =
    groups.mode === 'today'
      ? t.sidebarPlanning
      : groups.mode === 'tomorrow'
        ? `${t.tomorrowSection} · ${t.sidebarPlanning}`
        : `${t.todoistTasksHeading} · ${doc.date}`;

  const primaryHeading =
    groups.mode === 'today' ? t.todaySection : groups.mode === 'tomorrow' ? t.tomorrowSection : doc.date;

  const isWaitingForSync = !todoistHasSynced && tasks.length === 0;

  return (
    <aside className="sidebar no-print" aria-label={t.sidebarPlanning}>
      <div className="sidebar__head">
        <span className="sidebar__title">{modeHeading}</span>
        <span className="badge">
          {isWaitingForSync ? (todoistSyncing ? '…' : '—') : t.pendingCount(totalPending)}
        </span>
      </div>

      <div className="sidebar__filters">
        <div className="search-clear-wrap">
          <input
            className="input"
            aria-label={t.searchPlaceholder}
            placeholder={t.searchPlaceholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="search-clear-btn"
              aria-label={t.clearSearchAria}
              onClick={() => setQuery('')}
            >
              ×
            </button>
          )}
        </div>
        <ProjectSelect
          projects={projects}
          value={projectFilter}
          onChange={setProjectFilter}
          ariaLabel={t.filterByProject}
          includeAllOption
          align="right"
        />
      </div>

      {renderReplanCutSection()}

      {overdue.length > 0 && (
        <div className="sidebar__section">
          <div className="sidebar__sec-head sidebar__sec-head--overdue">
            <span>{t.overdueSection}</span>
            <span>{overdue.length}</span>
          </div>
          <div className="sidebar__cards">
            {overdue.map((t) => renderTaskCard(t, { isOverdue: true }))}
          </div>
        </div>
      )}

      <div className="sidebar__section">
        <div className="sidebar__sec-head">
          <span>{primaryHeading}</span>
          <span>{isWaitingForSync ? '…' : primary.length}</span>
        </div>
        {isWaitingForSync ? (
          <div className="sidebar__empty sidebar__empty--sync">
            {todoistSyncing ? (
              <span>{t.todoistSyncingMsg}</span>
            ) : (
              <>
                <span>{t.todoistNotSyncedMsg}</span>
                <button
                  type="button"
                  className="btn btn--sm"
                  style={{ marginTop: 8 }}
                  onClick={() => void syncTodoist()}
                >
                  {t.todoistSyncNowBtn}
                </button>
              </>
            )}
          </div>
        ) : primary.length > 0 ? (
          <div className="sidebar__cards">
            {primary.map((t) => renderTaskCard(t))}
          </div>
        ) : (
          <div className="sidebar__empty">{t.allCaughtUp}</div>
        )}
      </div>

      {carryOver.length > 0 && (
        <div className="sidebar__section">
          <div className="sidebar__sec-head">
            <span>{t.carryOverSection}</span>
            <span>{carryOver.length}</span>
          </div>
          <div className="sidebar__cards">
            {carryOver.map((t) => renderTaskCard(t, { isOverdue: true }))}
          </div>
        </div>
      )}

      {scheduled.length > 0 && (
        <div className="sidebar__section">
          <button
            className="sidebar__sec-head"
            onClick={() => setShowOnGrid((v) => !v)}
            aria-expanded={showOnGrid}
          >
            <span>{showOnGrid ? '▾' : '▸'} {t.scheduledTodaySection} ({scheduled.length})</span>
          </button>
          {showOnGrid && (
            <div className="sidebar__cards">
              {scheduled.map(({ task, block }) => {
                const st = taskSyncStatus[task.id];
                return (
                  <div
                    key={task.id}
                    className="task-card"
                    style={{ cursor: 'default' }}
                    title={t.openInTodoistTitle}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      openTodoistTask(task.id, todoistOpenTarget);
                    }}
                  >
                    <button
                      type="button"
                      className={`task-card__check task-card__check--${task.priority}`}
                      aria-label={t.completeAria(task.content)}
                      title={t.completeInTodoistTitle}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onClick={() => void completeTask(task.id)}
                    >
                      <span className="task-card__check-icon" aria-hidden="true">✓</span>
                    </button>
                    <div className="task-card__body">
                      <div className="task-card__title"><TaskTitle content={task.content} /></div>
                      <div className="task-card__meta">
                        <span>{formatMinutesHHMM(block.startMin)}–{formatMinutesHHMM(block.endMin)}</span>
                        {st === 'syncing' && <span className="badge badge--warn">{t.syncingEllipsis}</span>}
                        {st === 'error' && (
                          <button
                            className="btn btn--danger btn--sm"
                            onClick={() => void retryTaskSync(task.id)}
                          >
                            {t.retry}
                          </button>
                        )}
                      </div>
                    </div>
                    <div
                      className="task-card__actions task-card__actions--always"
                      onDoubleClick={(e) => e.stopPropagation()}
                    >
                      <div className="task-card__actions-row">
                        <button
                          type="button"
                          className="task-card__btn"
                          aria-label={t.openTodoistAria(task.content)}
                          title={t.openInTodoistTitle}
                          onClick={() => openTodoistTask(task.id, todoistOpenTarget)}
                        >
                          <PaperclipIcon />
                        </button>
                        <button
                          type="button"
                          className="task-card__btn"
                          aria-label={t.unscheduleBlockAria(task.content)}
                          title={t.unscheduleSidebarTitle}
                          onClick={() => unscheduleBlock(block.id)}
                        >
                          <UnscheduleIcon />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {hidden.length > 0 && (
        <div className="sidebar__section">
          <button
            className="sidebar__sec-head"
            onClick={() => setShowHidden((v) => !v)}
            aria-expanded={showHidden}
          >
            <span>{showHidden ? '▾' : '▸'} {t.hiddenTodaySection} ({hidden.length})</span>
          </button>
          {showHidden && (
            <div className="sidebar__cards">
              {hidden.map((t2) => (
                <div key={t2.id} className="task-card" style={{ cursor: 'default' }}>
                  <div className="task-card__body">
                    <div className="task-card__title"><TaskTitle content={t2.content} /></div>
                  </div>
                  <div className="task-card__actions task-card__actions--always">
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => unhideTask(t2.id)}
                    >
                      {t.restore}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {rescheduleState && (
        <ReschedulePopover
          currentDueDate={rescheduleState.dueDate}
          anchorRect={rescheduleState.anchorRect}
          onClose={() => setRescheduleState(null)}
          onSelectDate={(date) => {
            const id = rescheduleState.taskId;
            setRescheduleState(null);
            deferTask(id, date);
          }}
        />
      )}
    </aside>
  );
}
