import { useEffect, useRef, useState } from 'react';
import { isValidBranch, isValidRepo } from '../utils/validation';

function SettingsModal({ githubConfig, isConnected = false, onConnect, onDisconnect, onClose }) {
  const [token, setToken] = useState(githubConfig.token);
  const [repo, setRepo] = useState(githubConfig.repo);
  const [branch, setBranch] = useState(githubConfig.branch || 'main');
  const [status, setStatus] = useState({ message: '', type: '' });
  const [busy, setBusy] = useState(false);
  const [publicWarning, setPublicWarning] = useState('');
  const closeTimerRef = useRef(null);
  const backdropPressRef = useRef(false);

  useEffect(() => () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [busy, onClose]);

  const handleSave = async (allowPublic = false) => {
    const trimmedToken = token.trim();
    const trimmedRepo = repo.trim();
    const trimmedBranch = branch.trim() || 'main';

    if (!trimmedToken || !trimmedRepo) {
      setStatus({ message: '❌ Please enter both token and repository', type: 'error' });
      return;
    }
    if (!isValidRepo(trimmedRepo)) {
      setStatus({ message: '❌ Repository must look like owner/repo', type: 'error' });
      return;
    }
    if (!isValidBranch(trimmedBranch)) {
      setStatus({ message: '❌ Invalid branch name', type: 'error' });
      return;
    }

    const config = { token: trimmedToken, repo: trimmedRepo, branch: trimmedBranch };

    setBusy(true);
    setPublicWarning('');
    setStatus({ message: '⏳ Checking repository access...', type: '' });
    try {
      await onConnect(config, { allowPublic });
      setStatus({ message: '✅ Connected! Data loaded from GitHub.', type: 'success' });
      closeTimerRef.current = setTimeout(onClose, 1500);
    } catch (error) {
      if (error.code === 'PUBLIC_REPO') {
        setPublicWarning(error.message);
        setStatus({ message: '', type: '' });
      } else if (error.code === 'CANCELLED') {
        setStatus({ message: 'Connection cancelled. Your previous settings are unchanged.', type: '' });
      } else {
        setStatus({ message: `❌ ${error.message}`, type: 'error' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = () => {
    if (!confirm('Disconnect from GitHub? Your token will be removed from this browser and the app will use local storage only.')) {
      return;
    }
    if (onDisconnect() === false) return;
    setToken('');
    setPublicWarning('');
    setStatus({ message: '✅ Disconnected. Data is now stored on this device only.', type: 'success' });
  };

  // Close only when the press both starts and ends on the backdrop itself.
  const handleBackdropMouseDown = (e) => {
    backdropPressRef.current = e.target === e.currentTarget;
  };
  const handleBackdropClick = (e) => {
    if (backdropPressRef.current && e.target === e.currentTarget && !busy) onClose();
    backdropPressRef.current = false;
  };

  return (
    <div className="modal" onMouseDown={handleBackdropMouseDown} onClick={handleBackdropClick}>
      <div className="modal-content" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <h2 id="settings-title">⚙️ GitHub Settings</h2>
        <p className="modal-info">
          Connect to a private GitHub repository (recommended) to sync expenses across devices without exposing transactions in a public app repo.
        </p>
        {isConnected && (
          <p className="connection-current">
            Connected to <strong>{githubConfig.repo}</strong> ({githubConfig.branch})
          </p>
        )}
        <div className="form-row">
          <label htmlFor="settings-token">GitHub Token (fine-grained PAT with Contents: Read &amp; write)</label>
          <input
            id="settings-token"
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="github_pat_xxxxxxxxxxxx"
            autoComplete="off"
            disabled={busy}
          />
        </div>
        <div className="form-row">
          <label htmlFor="settings-repo">Data Repository (owner/repo)</label>
          <input
            id="settings-repo"
            type="text"
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            placeholder="username/splitter-data"
            disabled={busy}
          />
        </div>
        <div className="form-row">
          <label htmlFor="settings-branch">Branch</label>
          <input
            id="settings-branch"
            type="text"
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            placeholder="main"
            disabled={busy}
          />
        </div>

        {publicWarning && (
          <div className="public-repo-warning" role="alert">
            <strong>⚠️ Public repository</strong>
            <p>{publicWarning} Use a private repository unless you really want this data to be public.</p>
            <div className="modal-buttons">
              <button onClick={() => handleSave(true)} className="btn btn-danger btn-small" disabled={busy}>
                Connect anyway
              </button>
              <button onClick={() => setPublicWarning('')} className="btn btn-secondary btn-small" disabled={busy}>
                Choose another repo
              </button>
            </div>
          </div>
        )}

        <div className="modal-buttons">
          <button onClick={() => handleSave(false)} className="btn btn-primary" disabled={busy}>
            {busy ? 'Connecting…' : 'Save & Connect'}
          </button>
          <button onClick={onClose} className="btn btn-secondary" disabled={busy}>Cancel</button>
        </div>
        {isConnected && (
          <div className="disconnect-row">
            <button onClick={handleDisconnect} className="btn btn-disconnect btn-small" disabled={busy}>
              Disconnect GitHub
            </button>
          </div>
        )}
        {status.message && (
          <div className={`connection-status ${status.type}`}>
            {status.message}
          </div>
        )}
      </div>
    </div>
  );
}

export default SettingsModal;
