import { useEffect, useRef, useState } from 'react';
import { DEFAULT_GROUP_DISPLAY_NAME, INVALID_GROUP_NAME_CHARS, INVALID_GROUP_NAME_CHARS_LIST, sanitizeForDisplay, getDataFilename } from '../utils/helpers';

function GroupModal({ groups, currentGroup, busy = false, onClose, onCreateGroup, onDeleteGroup, switchGroup }) {
  const [newGroupName, setNewGroupName] = useState('');
  const [pendingAction, setPendingAction] = useState(null);
  const backdropPressRef = useRef(false);
  const isBusy = busy || pendingAction !== null;

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleCreateGroup = async () => {
    if (isBusy) return;
    const name = newGroupName.trim();

    if (!name) {
      alert('Please enter a group name');
      return;
    }

    if (INVALID_GROUP_NAME_CHARS.test(name)) {
      alert(`Group name cannot contain ${INVALID_GROUP_NAME_CHARS_LIST} characters`);
      return;
    }

    const newFilename = getDataFilename(name);
    if (groups.some(g => g.toLowerCase() === name.toLowerCase() || getDataFilename(g) === newFilename)) {
      alert('A group with this name already exists');
      return;
    }

    setPendingAction(`create:${name}`);
    try {
      await onCreateGroup(name);
      setNewGroupName('');
    } catch (error) {
      alert('Failed to create group: ' + error.message);
      return;
    } finally {
      setPendingAction(null);
    }

    if (confirm(`Group "${sanitizeForDisplay(name)}" created! Switch to it now?`)) {
      switchGroup(name);
      onClose();
    }
  };

  const handleSelectGroup = (name) => {
    switchGroup(name);
    onClose();
  };

  const handleDeleteGroup = async (name) => {
    if (isBusy) return;
    if (name === 'default') {
      alert('Cannot delete the default group');
      return;
    }

    if (!confirm(`Delete group "${sanitizeForDisplay(name)}"? This will also delete all expenses in this group.`)) {
      return;
    }

    setPendingAction(`delete:${name}`);
    try {
      await onDeleteGroup(name);
    } catch (error) {
      alert((error.partial ? '⚠️ ' : 'Failed to delete group: ') + error.message);
    } finally {
      setPendingAction(null);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') handleCreateGroup();
  };

  const handleBackdropMouseDown = (e) => {
    backdropPressRef.current = e.target === e.currentTarget;
  };
  const handleBackdropClick = (e) => {
    if (backdropPressRef.current && e.target === e.currentTarget) onClose();
    backdropPressRef.current = false;
  };

  return (
    <div className="modal" onMouseDown={handleBackdropMouseDown} onClick={handleBackdropClick}>
      <div className="modal-content" role="dialog" aria-modal="true" aria-labelledby="group-modal-title">
        <h2 id="group-modal-title">📁 Manage Groups</h2>
        <p className="modal-info">Create expense groups for different trips, events, or roommates.</p>
        <div className="form-row">
          <label htmlFor="newGroupName">New Group Name</label>
          <div className="input-group">
            <input
              type="text"
              id="newGroupName"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="e.g., Trip to Paris"
              disabled={isBusy}
            />
            <button onClick={handleCreateGroup} className="btn btn-primary btn-small" disabled={isBusy}>
              {pendingAction?.startsWith('create:') ? 'Creating…' : 'Create'}
            </button>
          </div>
        </div>
        <div className="form-row">
          <label>Existing Groups</label>
          <div className="groups-list" aria-busy={isBusy}>
            {groups.length === 0 ? (
              <p className="groups-empty">No groups yet.</p>
            ) : (
              groups.map(g => (
                <div key={g} className={`group-item${g === currentGroup ? ' group-item-active' : ''}`}>
                  <span className="group-name">
                    {g === 'default' ? DEFAULT_GROUP_DISPLAY_NAME : g}
                  </span>
                  <div className="group-actions">
                    <button className="select-btn" onClick={() => handleSelectGroup(g)} disabled={isBusy}>
                      Select
                    </button>
                    {g !== 'default' && (
                      <button className="delete-btn" onClick={() => handleDeleteGroup(g)} disabled={isBusy}>
                        {pendingAction === `delete:${g}` ? 'Deleting…' : 'Delete'}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
        <div className="modal-buttons">
          <button onClick={onClose} className="btn btn-secondary">Close</button>
        </div>
      </div>
    </div>
  );
}

export default GroupModal;
