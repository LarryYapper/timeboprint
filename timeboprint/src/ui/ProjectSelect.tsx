import { useEffect, useMemo, useRef, useState } from 'react';
import type { TodoistProjectDTO } from '../../shared/types.ts';
import { useT } from '../i18n';
import {
  loadProjectUsage,
  partitionProjectsByUsage,
  recordProjectUsage,
  type ProjectUsageMap,
} from '../persistence/projectUsage';

interface Props {
  projects: TodoistProjectDTO[];
  value: string;
  onChange: (projectId: string) => void;
  ariaLabel: string;
  includeAllOption?: boolean;
  allLabel?: string;
  align?: 'left' | 'right';
}

export function ProjectSelect({
  projects,
  value,
  onChange,
  ariaLabel,
  includeAllOption = false,
  allLabel,
  align = 'right',
}: Props) {
  const { t } = useT();
  const resolvedAllLabel = allLabel ?? t.allProjects;
  const [open, setOpen] = useState(false);
  const [usage, setUsage] = useState<ProjectUsageMap>(() => loadProjectUsage());
  const rootRef = useRef<HTMLDivElement>(null);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === value) ?? null,
    [projects, value],
  );

  const { frequent, rest } = useMemo(
    () => partitionProjectsByUsage(projects, usage),
    [projects, usage],
  );

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function handleSelect(projectId: string) {
    if (projectId) {
      setUsage(recordProjectUsage(projectId));
    }
    onChange(projectId);
    setOpen(false);
  }

  function renderOption(p: TodoistProjectDTO) {
    const isSelected = p.id === value;
    return (
      <button
        key={p.id}
        type="button"
        role="option"
        aria-selected={isSelected}
        className={`proj-select__opt${isSelected ? ' is-selected' : ''}`}
        onClick={() => handleSelect(p.id)}
      >
        <span className="proj-select__opt-main">
          <span className="dot" style={{ background: p.color }} />
          <span className="proj-select__opt-name">{p.name}</span>
        </span>
        {isSelected && <span className="proj-select__check" aria-hidden="true">✓</span>}
      </button>
    );
  }

  return (
    <div ref={rootRef} className="proj-select">
      <button
        type="button"
        className={`proj-select__trigger${open ? ' is-open' : ''}`}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setUsage(loadProjectUsage());
          setOpen((v) => !v);
        }}
      >
        <span className="proj-select__value">
          {selectedProject ? (
            <>
              <span className="dot" style={{ background: selectedProject.color }} />
              <span className="proj-select__label">{selectedProject.name}</span>
            </>
          ) : (
            <span className="proj-select__label proj-select__label--muted">{resolvedAllLabel}</span>
          )}
        </span>
        <span className="proj-select__chev" aria-hidden="true">▾</span>
      </button>

      {open && (
        <div
          className={`proj-select__menu proj-select__menu--${align}`}
          role="listbox"
          aria-label={ariaLabel}
        >
          {includeAllOption && (
            <>
              <button
                type="button"
                role="option"
                aria-selected={value === ''}
                className={`proj-select__opt${value === '' ? ' is-selected' : ''}`}
                onClick={() => handleSelect('')}
              >
                <span className="proj-select__opt-main">
                  <span className="proj-select__opt-name">{resolvedAllLabel}</span>
                </span>
                {value === '' && <span className="proj-select__check" aria-hidden="true">✓</span>}
              </button>
              {projects.length > 0 && <div className="proj-select__sep" />}
            </>
          )}

          {frequent.length > 0 && (
            <>
              <div className="proj-select__group">{t.frequentGroup}</div>
              {frequent.map(renderOption)}
              {rest.length > 0 && <div className="proj-select__sep" />}
            </>
          )}

          {rest.length > 0 && (
            <>
              {frequent.length > 0 && <div className="proj-select__group">{t.allGroup}</div>}
              {rest.map(renderOption)}
            </>
          )}

          {projects.length === 0 && !includeAllOption && (
            <div className="proj-select__empty">No projects loaded</div>
          )}
        </div>
      )}
    </div>
  );
}
