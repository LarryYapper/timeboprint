import { useEffect, useRef } from 'react';
import { usePlanner } from '../store/usePlanner';

/**
 * The block-creator popup. Opens when `creatorPrefill` is set (toolbar button, the
 * "Q" shortcut, or clicking an empty grid cell). The single input is prefilled with
 * the clicked time as "HHMM " and — unlike the native window.prompt, which selects
 * the whole default — we drop the caret AFTER the prefill so typing appends the
 * label instead of overwriting the time. Enter adds, Escape / backdrop cancels.
 */
export function CreateBlockDialog() {
  const prefill = usePlanner((s) => s.creatorPrefill);
  const commit = usePlanner((s) => s.commitCreator);
  const cancel = usePlanner((s) => s.cancelCreator);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (prefill == null) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    const end = el.value.length;
    el.setSelectionRange(end, end); // caret after the prefilled time, nothing selected
  }, [prefill]);

  if (prefill == null) return null;

  const submit = () => commit(inputRef.current?.value ?? prefill);

  return (
    <div className="dialog no-print" role="dialog" aria-modal="true" aria-label="Add block"
      onMouseDown={(e) => { if (e.target === e.currentTarget) cancel(); }}>
      <div className="dialog__card dialog__card--slim">
        <h3>Add block</h3>
        <label className="field">
          <span>Time · label · minutes — e.g. "1700 Do laundry 60"</span>
          <input
            ref={inputRef}
            className="input"
            aria-label="New block"
            defaultValue={prefill}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); submit(); }
              else if (e.key === 'Escape') { e.preventDefault(); cancel(); }
            }}
          />
        </label>
        <div className="dialog__actions">
          <button className="btn" onClick={cancel}>Cancel</button>
          <button className="btn btn--primary" onClick={submit}>Add</button>
        </div>
      </div>
    </div>
  );
}
