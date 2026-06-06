export function SettingsDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="no-print" role="dialog" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.3)' }}>
      <div style={{ background: '#fff', maxWidth: 480, margin: '40px auto', padding: 20 }}>
        <h3>Settings</h3>
        <button onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
