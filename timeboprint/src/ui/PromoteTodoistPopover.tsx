import { useEffect, useRef, useState } from 'react';
import { clamp } from '../../shared/date.ts';
import type { TodoistProjectDTO } from '../../shared/types.ts';
import { useT } from '../i18n';
import { ProjectSelect } from './ProjectSelect';

interface Props {
  label: string;
  projects: TodoistProjectDTO[];
  anchorRect: DOMRect;
  onSubmit: (opts: { projectId?: string; priority: 1 | 2 | 3 | 4 }) => Promise<void>;
  onClose: () => void;
}

const PRIORITY_LEVELS: Array<{ value: 1 | 2 | 3 | 4; label: string; dot: string }> = [
  { value: 1, label: 'P1', dot: '#dc2626' },
  { value: 2, label: 'P2', dot: '#d97706' },
  { value: 3, label: 'P3', dot: '#2563eb' },
  { value: 4, label: 'P4', dot: '#d4d4d8' },
];

export function PromoteTodoistPopover({ label, projects, anchorRect, onSubmit, onClose }: Props) {
  const { t } = useT();
  const inbox = projects.find((p) => p.isInboxProject) ?? projects[0];
  const [projectId, setProjectId] = useState<string>(inbox?.id ?? '');
  const [priority, setPriority] = useState<1 | 2 | 3 | 4>(4);
  const [submitting, setSubmitting] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    submitRef.current?.focus();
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

  async function handleConfirm() {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onSubmit({ projectId: projectId || undefined, priority });
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  const popW = 264;
  const popH = 166;
  const style: React.CSSProperties =
    typeof window !== 'undefined' && anchorRect.width > 0
      ? {
          position: 'fixed',
          left: clamp(anchorRect.left, 8, Math.max(8, window.innerWidth - popW - 8)),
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
      className="promote-pop no-print"
      role="dialog"
      aria-label={t.promoteDialogAria(label)}
      style={style}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="promote-pop__head">
        <span className="promote-pop__title">{t.addToTodoist}</span>
        <span className="promote-pop__label" title={label}>{label}</span>
      </div>
      {projects.length > 0 && (
        <ProjectSelect
          projects={projects}
          value={projectId}
          onChange={setProjectId}
          ariaLabel={t.todoistProjectAria}
          includeAllOption={false}
        />
      )}
      <div className="promote-pop__pri-group" role="group" aria-label={t.priorityGroupAria}>
        {PRIORITY_LEVELS.map((p) => (
          <button
            key={p.value}
            type="button"
            className={`promote-pop__pri-btn${priority === p.value ? ' is-on' : ''}`}
            aria-pressed={priority === p.value}
            onClick={() => setPriority(p.value)}
          >
            <span className="dot" style={{ background: p.dot }} />
            <span>{p.label}</span>
          </button>
        ))}
      </div>
      <div className="promote-pop__actions">
        <button type="button" className="btn btn--sm" onClick={onClose}>{t.cancel}</button>
        <button
          ref={submitRef}
          type="button"
          className="btn btn--sm btn--primary"
          disabled={submitting}
          onClick={() => void handleConfirm()}
        >
          {submitting ? t.addingEllipsis : t.addToTodoist}
        </button>
      </div>
    </div>
  );
}
