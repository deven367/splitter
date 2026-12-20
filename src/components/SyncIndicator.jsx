const STATUSES = {
  pending: { text: '⏳ Pending...', className: 'pending' },
  syncing: { text: '🔄 Syncing...', className: 'syncing' },
  synced: { text: '✅ Synced', className: 'synced sync-indicator-fade' },
  error: { text: '❌ Sync failed — see banner', className: 'error' },
  conflict: { text: '⚠️ Sync conflict — action needed', className: 'conflict' }
};

// No inline styles: visibility/fade is handled by CSS classes (strict CSP).
function SyncIndicator({ status }) {
  const s = STATUSES[status];
  if (!s) return null; // 'local' / 'idle'

  return (
    <div
      className={`sync-indicator ${s.className}`}
      role={status === 'error' || status === 'conflict' ? 'alert' : 'status'}
      aria-live="polite"
    >
      {s.text}
    </div>
  );
}

export default SyncIndicator;
