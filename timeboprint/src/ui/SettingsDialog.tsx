import { usePlanner } from '../store/usePlanner';
import { exportAll, importAll } from '../persistence/storage';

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
    <div className="no-print" role="dialog" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.3)' }}>
      <div style={{ background: '#fff', maxWidth: 480, margin: '40px auto', padding: 20 }}>
        <h3>Settings</h3>

        <label>Start hour <input aria-label="Start hour" type="number" min={0} max={23}
          value={doc.startHour} onChange={(e) => setRange(Number(e.target.value), doc.endHour)} /></label>
        <br />
        <label>End hour <input aria-label="End hour" type="number" min={0} max={23}
          value={doc.endHour} onChange={(e) => setRange(doc.startHour, Number(e.target.value))} /></label>
        <br />
        <label>Title <input value={doc.title} onChange={(e) => setText({ title: e.target.value })} /></label>
        <br />
        <label>Quote <textarea value={doc.quote} onChange={(e) => setText({ quote: e.target.value })} /></label>
        <br />
        <label>Todoist API token{' '}
          <input
            aria-label="Todoist API token"
            type="password"
            value={settings.todoistToken ?? ''}
            onChange={(e) => updateSettings({ todoistToken: e.target.value })}
          />
        </label>
        <div style={{ fontSize: 11, color: '#666' }}>
          Todoist → Settings → Integrations → Developer → API token.
        </div>
        <br />
        <label>Excluded Todoist projects{' '}
          <input
            aria-label="Excluded Todoist projects"
            value={(settings.excludedTodoistProjects ?? []).join(', ')}
            onChange={(e) =>
              updateSettings({ excludedTodoistProjects: e.target.value.split(',').map((s) => s.trim()) })
            }
          />
        </label>
        <div style={{ fontSize: 11, color: '#666' }}>
          Comma-separated project names to skip when importing (case-insensitive).
        </div>

        <hr />
        <button onClick={download}>Export backup</button>
        <input aria-label="Import backup" type="file" accept="application/json"
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />

        <hr />
        <button onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
