import { useEffect, useState } from 'react';
import { usePlanner } from './store/usePlanner';
import { Planner } from './ui/Planner';
import { Toolbar } from './ui/Toolbar';
import { SettingsDialog } from './ui/SettingsDialog';
import { CreateBlockDialog } from './ui/CreateBlockDialog';

function today(): string {
  // Local date (not UTC) so the day is correct in timezones ahead of UTC.
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export default function App() {
  const openDate = usePlanner((s) => s.openDate);
  const selectedId = usePlanner((s) => s.selectedId);
  const remove = usePlanner((s) => s.remove);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => { openDate(today()); }, [openDate]);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId
          && !(e.target as HTMLElement).matches('input,textarea')) {
        remove(selectedId);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, remove]);

  return (
    <div>
      <Toolbar onOpenSettings={() => setSettingsOpen(true)} />
      <Planner />
      <CreateBlockDialog />
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
