import { usePlanner } from '../store/usePlanner';
import { exportAll, importAll } from '../persistence/storage';
import { DEFAULT_SETTINGS } from '../constants';

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const doc = usePlanner((s) => s.doc);
  const setRange = usePlanner((s) => s.setRange);
  const setText = usePlanner((s) => s.setText);
  const openDate = usePlanner((s) => s.openDate);
  const settings = usePlanner((s) => s.settings);
  const updateSettings = usePlanner((s) => s.updateSettings);
  if (!doc) return null;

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
    <div className="dialog no-print" role="dialog">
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
