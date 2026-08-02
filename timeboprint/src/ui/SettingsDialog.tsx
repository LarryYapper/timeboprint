import { useEffect } from 'react';
import { usePlanner } from '../store/usePlanner';
import { exportAll, importAll } from '../persistence/storage';
import { DEFAULT_SETTINGS } from '../constants';
import { createBlock, type Block } from '../core/model';

const minToHHMM = (m: number) =>
  `${String(Math.floor(Math.min(m, 1439) / 60)).padStart(2, '0')}:${String(Math.min(m, 1439) % 60).padStart(2, '0')}`;
const hhmmToMin = (s: string) => {
  const [h, mm] = s.split(':').map(Number);
  return (h || 0) * 60 + (mm || 0);
};

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const doc = usePlanner((s) => s.doc);
  const setRange = usePlanner((s) => s.setRange);
  const setText = usePlanner((s) => s.setText);
  const openDate = usePlanner((s) => s.openDate);
  const settings = usePlanner((s) => s.settings);
  const updateSettings = usePlanner((s) => s.updateSettings);
  const saveSkeleton = usePlanner((s) => s.saveSkeleton);
  const detectedTodoistUserId = usePlanner((s) => s.detectedTodoistUserId);

  // Escape closes the dialog — the standard expectation for a modal.
  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!doc) return null;

  const patchRoutine = (i: number, patch: Partial<Block>) =>
    updateSettings({ skeleton: settings.skeleton.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  const removeRoutine = (i: number) =>
    updateSettings({ skeleton: settings.skeleton.filter((_, j) => j !== i) });
  const addRoutine = () =>
    updateSettings({
      skeleton: [...settings.skeleton, createBlock({
        label: 'New routine', startMin: doc.startHour * 60, endMin: doc.startHour * 60 + 60,
        colStart: 0, colSpan: 4, color: '#f5c443', source: 'skeleton',
      })],
    });

  function download() {
    const blob = new Blob([exportAll()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'timeboprint-backup.json';
    a.click();
  }
  async function upload(file: File) {
    importAll(await file.text());
    openDate(doc!.date); // reload current day from restored data
  }

  return (
    // Clicking the dim backdrop (but not the card) dismisses the dialog.
    <div className="dialog no-print" role="dialog" aria-modal="true"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog__card">
        <h3>Settings</h3>

        <div className="dialog__heading">Planner</div>
        <div className="field field--row">
          <label>Start hour</label>
          <input className="input" aria-label="Start hour" type="number" min={0} max={23}
            value={doc.startHour} onChange={(e) => setRange(Number(e.target.value), doc.endHour)} />
          <label>End hour</label>
          <input className="input" aria-label="End hour" type="number" min={0} max={23}
            value={doc.endHour} onChange={(e) => setRange(doc.startHour, Number(e.target.value))} />
        </div>
        <div className="field"><label>Title</label>
          <input className="input" value={doc.title} onChange={(e) => setText({ title: e.target.value })} /></div>
        <div className="field"><label>Quote</label>
          <textarea className="input" value={doc.quote} onChange={(e) => setText({ quote: e.target.value })} /></div>

        <div className="dialog__heading">Todoist</div>
        <div className="field"><label>Todoist API token</label>
          <input className="input" aria-label="Todoist API token" type="password"
            value={settings.todoistToken ?? ''} onChange={(e) => updateSettings({ todoistToken: e.target.value })} />
          <div className="dialog__hint">Todoist → Settings → Integrations → Developer → API token.</div>
        </div>
        <div className="field"><label>Excluded Todoist projects</label>
          <input className="input" aria-label="Excluded Todoist projects"
            value={(settings.excludedTodoistProjects ?? []).join(', ')}
            onChange={(e) => updateSettings({ excludedTodoistProjects: e.target.value.split(',').map((s) => s.trim()) })} />
          <div className="dialog__hint">Comma-separated project names to skip when importing (case-insensitive).</div>
        </div>
        <div className="field"><label>Assigned-to-me-only projects</label>
          <input className="input" aria-label="Assigned-to-me-only projects"
            value={(settings.assignedOnlyProjects ?? []).join(', ')}
            onChange={(e) => updateSettings({ assignedOnlyProjects: e.target.value.split(',').map((s) => s.trim()) })} />
          <div className="dialog__hint">In these shared projects (e.g. Delegované úkoly), import only tasks assigned to you.</div>
        </div>
        <div className="field"><label>My Todoist user id (optional)</label>
          <input className="input" aria-label="My Todoist user id"
            value={settings.todoistUserId ?? ''}
            onChange={(e) => updateSettings({ todoistUserId: e.target.value })} />
          <div className="dialog__hint">
            Usually not needed — it’s auto-detected on import. {detectedTodoistUserId
              ? <>Detected on last import: <b>{detectedTodoistUserId}</b>.</>
              : <>If filtering is wrong, run a Todoist import once; the detected id will appear here to copy.</>}
          </div>
        </div>

        <div className="dialog__heading">Google Calendar (birthdays)</div>
        <div className="field"><label>OAuth client ID</label>
          <input className="input" aria-label="Google OAuth client ID"
            value={settings.googleClientId ?? ''}
            onChange={(e) => updateSettings({ googleClientId: e.target.value })} />
          <div className="dialog__hint">Google Cloud Console → Credentials → OAuth client (Web). Enable the Calendar API and add this site’s origin to Authorized JavaScript origins. Then use “🎂 Birthdays” in the toolbar.</div>
        </div>
        <div className="field"><label>Birthday calendar name</label>
          <input className="input" aria-label="Birthday calendar name"
            value={settings.birthdayCalendar ?? ''}
            onChange={(e) => updateSettings({ birthdayCalendar: e.target.value })} />
          <div className="dialog__hint">All-day events from this calendar show next to the title (emoji/case-insensitive).</div>
        </div>

        <div className="dialog__heading">IGOR desk timer</div>
        <div className="field"><label>Hostname</label>
          <input className="input" aria-label="IGOR hostname"
            value={settings.igorHost ?? ''}
            onChange={(e) => updateSettings({ igorHost: e.target.value })} />
          <div className="dialog__hint">Today’s blocks (everything except your daily routines) are sent here as you edit them. IGOR announces each block and runs a countdown for it. Leave as <code>igor.local</code> unless you renamed the device.</div>
        </div>

        <div className="dialog__heading">Daily routines</div>
        <div className="dialog__hint">Your recurring skeleton blocks. Edit, then “Save” to roll the routines forward — today and every later day update (your tasks stay put); past days are left alone.</div>
        <div className="routines">
          {settings.skeleton.map((b, i) => (
            <div className="routine" key={b.id}>
              <input className="input routine__label" aria-label="Routine label" value={b.label}
                onChange={(e) => patchRoutine(i, { label: e.target.value })} />
              <input className="input routine__time" aria-label={`Start of ${b.label}`} type="time"
                value={minToHHMM(b.startMin)} onChange={(e) => patchRoutine(i, { startMin: hhmmToMin(e.target.value) })} />
              <input className="input routine__time" aria-label={`End of ${b.label}`} type="time"
                value={minToHHMM(b.endMin)} onChange={(e) => patchRoutine(i, { endMin: hhmmToMin(e.target.value) })} />
              <input className="routine__color" aria-label={`Colour of ${b.label}`} type="color"
                value={b.color} onChange={(e) => patchRoutine(i, { color: e.target.value })} />
              <button className="btn--icon btn--ghost" aria-label={`Delete ${b.label}`}
                onClick={() => removeRoutine(i)}>✕</button>
            </div>
          ))}
        </div>
        <div className="field field--row">
          <button className="btn" onClick={addRoutine}>+ Add routine</button>
          <button className="btn btn--primary" onClick={saveSkeleton}>Save</button>
        </div>

        <div className="dialog__heading">Colours</div>
        <button className="btn" onClick={() => updateSettings({
          skeleton: DEFAULT_SETTINGS.skeleton,
          categories: DEFAULT_SETTINGS.categories,
          taskPalette: DEFAULT_SETTINGS.taskPalette,
        })}>Restore default colours</button>
        <div className="dialog__hint">Re-open the day to re-apply skeleton colours.</div>

        <div className="dialog__heading">Backup</div>
        <div className="field field--row">
          <button className="btn" onClick={download}>Export backup</button>
          <input aria-label="Import backup" type="file" accept="application/json"
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </div>

        <div style={{ marginTop: 16 }}>
          <button className="btn btn--primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
