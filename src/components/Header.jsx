import { DEFAULT_GROUP_DISPLAY_NAME } from '../utils/helpers';

function Header({
  groups,
  currentGroup,
  onGroupChange,
  onShowGroupModal,
  onShowPaymentModal,
  onShowSettings,
  isLoading = false,
  actionsDisabled = false,
  groupSelectDisabled = false
}) {
  const options = groups.includes(currentGroup) ? groups : [...groups, currentGroup];

  return (
    <header>
      <h1>💰 Splitter</h1>
      <div className="header-controls">
        {isLoading && (
          <span className="header-loading" role="status" aria-label="Loading group">
            <span className="loading-spinner" aria-hidden="true" />
          </span>
        )}
        <div className="group-selector">
          <select
            id="groupSelect"
            aria-label="Select group"
            value={currentGroup}
            disabled={groupSelectDisabled}
            onChange={(e) => onGroupChange(e.target.value)}
          >
            {options.map(g => (
              <option key={g} value={g}>
                {g === 'default' ? DEFAULT_GROUP_DISPLAY_NAME : g}
              </option>
            ))}
          </select>
          <button onClick={onShowGroupModal} className="btn btn-small btn-secondary" title="Manage Groups">
            + Group
          </button>
        </div>
        <button
          onClick={onShowPaymentModal}
          className="btn btn-small btn-success"
          title={actionsDisabled ? 'Wait for the group to finish loading' : 'Record Payment'}
          disabled={actionsDisabled}
        >
          💸 Pay
        </button>
        <button onClick={onShowSettings} className="settings-btn" aria-label="GitHub settings">⚙️</button>
      </div>
    </header>
  );
}

export default Header;
