import { useEffect, useMemo, useRef, useState } from 'react';
import { formatMinutesHHMM } from '../../shared/date.ts';
import type { TodoistProjectDTO } from '../../shared/types.ts';
import { clamp, MIN_BLOCK } from '../core/time';
import {
  applyHashAutocomplete,
  detectHashAutocomplete,
  parseQuickAdd,
} from '../core/quickAddParser';
import {
  loadProjectUsage,
  partitionProjectsByUsage,
  recordProjectUsage,
} from '../persistence/projectUsage';
import { usePlanner, type CreatorState } from '../store/usePlanner';
import { useT } from '../i18n';
import { ProjectSelect } from './ProjectSelect';

const DURATION_PRESETS = [
  { label: '15m', min: 15 },
  { label: '30m', min: 30 },
  { label: '45m', min: 45 },
  { label: '1h', min: 60 },
  { label: '1.5h', min: 90 },
  { label: '2h', min: 120 },
] as const;

const PRIORITY_LEVELS: Array<{ value: 1 | 2 | 3 | 4; label: string; dot: string }> = [
  { value: 1, label: 'P1', dot: '#dc2626' },
  { value: 2, label: 'P2', dot: '#d97706' },
  { value: 3, label: 'P3', dot: '#2563eb' },
  { value: 4, label: 'P4', dot: '#d4d4d8' },
];

function formatDurationCompact(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

function CreateBlockDialogInner({ creator }: { creator: CreatorState }) {
  const { t } = useT();
  const doc = usePlanner((s) => s.doc);
  const commit = usePlanner((s) => s.commitCreator);
  const cancel = usePlanner((s) => s.cancelCreator);
  const setCreatorPreview = usePlanner((s) => s.setCreatorPreview);
  const hasTodoistToken = usePlanner((s) => s.secretsStatus.hasTodoistToken);
  const projects = usePlanner((s) => s.todoistProjects);

  const inbox = projects.find((p) => p.isInboxProject) ?? projects[0];
  const dayStartMin = (doc?.startHour ?? 6) * 60;
  const dayEndMin = ((doc?.endHour ?? 23) + 1) * 60;

  const [rawInput, setRawInput] = useState('');
  const [caret, setCaret] = useState(0);
  const [durationOverride, setDurationOverride] = useState<number | null>(null);
  const [preferDurationOverride, setPreferDurationOverride] = useState(false);
  const [todoistManualOverride, setTodoistManualOverride] = useState<boolean | null>(null);
  const [projectIdOverride, setProjectIdOverride] = useState<string | null>(null);
  const [priorityOverride, setPriorityOverride] = useState<1 | 2 | 3 | 4 | null>(null);
  const [acIndex, setAcIndex] = useState(0);
  const [acDismissed, setAcDismissed] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(
    () =>
      parseQuickAdd(rawInput, {
        defaultStartMin: creator.startMin,
        defaultDurationMin: durationOverride ?? creator.durationMin,
        dayStartMin,
        dayEndMin,
        projects,
      }),
    [rawInput, creator.startMin, creator.durationMin, durationOverride, dayStartMin, dayEndMin, projects],
  );

  const effectiveDuration = (parsed.hasExplicitDuration && !preferDurationOverride)
    ? parsed.durationMin
    : clamp(durationOverride ?? creator.durationMin, MIN_BLOCK, dayEndMin - parsed.startMin);
  const effectiveEndMin = Math.min(dayEndMin, parsed.startMin + effectiveDuration);

  const addToTodoist = hasTodoistToken && (todoistManualOverride ?? true);
  const effectiveProjectId = projectIdOverride ?? parsed.matchedProject?.id ?? inbox?.id ?? '';
  const effectivePriority = parsed.priority ?? priorityOverride ?? 4;

  const hashMatch = useMemo(() => {
    if (!hasTodoistToken || acDismissed) return null;
    return detectHashAutocomplete(rawInput, caret);
  }, [rawInput, caret, hasTodoistToken, acDismissed]);

  const acProjects = useMemo(() => {
    if (!hashMatch) return [];
    const usage = loadProjectUsage();
    const { frequent, rest } = partitionProjectsByUsage(projects, usage);
    const q = hashMatch.query.trim().toLowerCase();
    const filterFn = (p: TodoistProjectDTO) => !q || p.name.toLowerCase().includes(q);
    return [...frequent.filter(filterFn), ...rest.filter(filterFn)].slice(0, 8);
  }, [hashMatch, projects]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setCreatorPreview({ startMin: parsed.startMin, durMin: effectiveDuration });
  }, [parsed.startMin, effectiveDuration, setCreatorPreview]);

  function selectAutocomplete(proj: TodoistProjectDTO) {
    if (!hashMatch) return;
    const { nextText, nextCaret } = applyHashAutocomplete(rawInput, hashMatch, proj);
    setRawInput(nextText);
    setCaret(nextCaret);
    setProjectIdOverride(proj.id);
    setTodoistManualOverride(true);
    setAcIndex(0);
    setAcDismissed(false);
    recordProjectUsage(proj.id);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      }
    });
  }

  function handleSubmit(keepOpenForNext: boolean) {
    if (!parsed.label) return;
    void commit({
      label: parsed.label,
      startMin: parsed.startMin,
      durationMin: effectiveDuration,
      addToTodoist,
      projectId: addToTodoist ? (effectiveProjectId || undefined) : undefined,
      priority: addToTodoist ? effectivePriority : undefined,
      keepOpenForNext,
    });
  }

  // Anchored popover positioning when triggered from grid drag/click
  const cardStyle: React.CSSProperties | undefined = useMemo(() => {
    const a = creator.anchorRect;
    if (!a || typeof window === 'undefined' || window.innerWidth <= 860) return undefined;
    const cardW = 400;
    const fitsRight = a.right + 12 + cardW <= window.innerWidth - 12;
    const left = fitsRight
      ? a.right + 12
      : Math.max(12, a.left - cardW - 12);
    const top = clamp(a.top - 8, 12, Math.max(12, window.innerHeight - 330));
    return { position: 'fixed', left, top, margin: 0 };
  }, [creator.anchorRect]);

  const showAc = hashMatch !== null && acProjects.length > 0;
  const safeAcIdx = acProjects.length > 0 ? Math.min(acIndex, acProjects.length - 1) : 0;

  return (
    <div
      className="quick-add-backdrop no-print"
      role="dialog"
      aria-modal="true"
      aria-label={t.quickAddDialogAria}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
    >
      <div
        className={`quick-add${cardStyle ? '' : ' quick-add--centered'}`}
        style={cardStyle}
      >
        <div className="quick-add__head">
          <span className="quick-add__title">{t.quickAddTitle}</span>
          <span className="quick-add__time" aria-label={t.selectedRangeAria}>
            {formatMinutesHHMM(parsed.startMin)} – {formatMinutesHHMM(effectiveEndMin)} ({formatDurationCompact(effectiveDuration)})
          </span>
        </div>

        <div className="quick-add__input-wrap">
          <input
            ref={inputRef}
            className="input quick-add__input"
            aria-label={t.quickAddCommandAria}
            placeholder={t.quickAddPlaceholder}
            value={rawInput}
            onChange={(e) => {
              setRawInput(e.target.value);
              setCaret(e.target.selectionStart ?? e.target.value.length);
              setPreferDurationOverride(false);
              setAcDismissed(false);
              setAcIndex(0);
            }}
            onClick={(e) => {
              const el = e.currentTarget;
              setCaret(el.selectionStart ?? el.value.length);
            }}
            onKeyUp={(e) => {
              const el = e.currentTarget;
              setCaret(el.selectionStart ?? el.value.length);
            }}
            onKeyDown={(e) => {
              if (e.altKey && (e.key === 't' || e.key === 'T')) {
                e.preventDefault();
                if (hasTodoistToken) setTodoistManualOverride((v) => !(v ?? true));
                return;
              }
              if (showAc) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setAcIndex((i) => (i + 1) % acProjects.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setAcIndex((i) => (i - 1 + acProjects.length) % acProjects.length);
                  return;
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault();
                  selectAutocomplete(acProjects[safeAcIdx]);
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setAcDismissed(true);
                  return;
                }
              }
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSubmit(e.shiftKey);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancel();
              }
            }}
          />

          {showAc && (
            <div className="quick-add__ac" role="listbox" aria-label="Todoist project suggestions">
              {acProjects.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  role="option"
                  aria-selected={idx === safeAcIdx}
                  className={`proj-select__opt${idx === safeAcIdx ? ' is-selected' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectAutocomplete(p);
                  }}
                >
                  <span className="proj-select__opt-main">
                    <span className="dot" style={{ background: p.color }} />
                    <span className="proj-select__opt-name">{p.name}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="quick-add__pills" role="group" aria-label="Duration presets">
          {DURATION_PRESETS.map((preset) => (
            <button
              key={preset.min}
              type="button"
              className={`quick-add__pill${effectiveDuration === preset.min ? ' is-on' : ''}`}
              onClick={() => {
                setDurationOverride(preset.min);
                setPreferDurationOverride(true);
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="quick-add__todoist-row">
          <div className="quick-add__todoist-top">
            <label className="field--check" style={{ fontSize: 12 }}>
              <input
                type="checkbox"
                checked={addToTodoist}
                disabled={!hasTodoistToken}
                onChange={(e) => setTodoistManualOverride(e.target.checked)}
              />
              <span>{t.addToTodoist}</span>
            </label>
            {!hasTodoistToken && (
              <span className="quick-add__hint">{t.connectTodoistPrompt}</span>
            )}
          </div>

          {addToTodoist && hasTodoistToken && (
            <div className="quick-add__todoist-controls">
              {projects.length > 0 && (
                <ProjectSelect
                  projects={projects}
                  value={effectiveProjectId}
                  onChange={(id) => setProjectIdOverride(id)}
                  ariaLabel={t.todoistProjectAria}
                  allLabel="Inbox"
                  align="left"
                />
              )}
              <div className="quick-add__pri-group" role="group" aria-label={t.priorityGroupAria}>
                {PRIORITY_LEVELS.map((lv) => (
                  <button
                    key={lv.value}
                    type="button"
                    aria-pressed={effectivePriority === lv.value}
                    className={`quick-add__pri-btn${effectivePriority === lv.value ? ' is-on' : ''}`}
                    onClick={() => setPriorityOverride(lv.value)}
                  >
                    <span className="dot" style={{ background: lv.dot }} />
                    <span>{lv.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="quick-add__foot">
          <span className="quick-add__hint">{t.quickAddHint}</span>
          <div className="quick-add__actions">
            <button type="button" className="btn btn--sm" onClick={cancel}>{t.cancel}</button>
            <button
              type="button"
              className="btn btn--sm"
              disabled={!parsed.label}
              onClick={() => handleSubmit(true)}
            >
              {t.addNext}
            </button>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              disabled={!parsed.label}
              onClick={() => handleSubmit(false)}
            >
              {t.addBtn}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CreateBlockDialog() {
  const creator = usePlanner((s) => s.creator);
  if (!creator) return null;
  return <CreateBlockDialogInner key={creator.sessionKey} creator={creator} />;
}
