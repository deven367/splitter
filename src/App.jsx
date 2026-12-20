import { useEffect, useState } from 'react';
import { useGitHubSync, connectionKeyFor } from './hooks/useGitHubSync';
import { useAppState } from './hooks/useAppState';
import Header from './components/Header';
import SettingsModal from './components/SettingsModal';
import GroupModal from './components/GroupModal';
import PaymentModal from './components/PaymentModal';
import EditExpenseModal from './components/EditExpenseModal';
import MembersList from './components/MembersList';
import ExpenseForm from './components/ExpenseForm';
import ExpensesList from './components/ExpensesList';
import BalancesTab from './components/BalancesTab';
import SettlementsTab from './components/SettlementsTab';
import SyncIndicator from './components/SyncIndicator';
import { calculateBalances, calculateSettlements, calculateTotalSpending, toCents } from './utils/calculations';
import { formatDateForExport, toDateInputValue } from './utils/expenseDisplay';
import { DEFAULT_GROUP_DISPLAY_NAME, sanitizeForDisplay } from './utils/helpers';

const CURRENT_GROUP_KEY = 'splitter_current_group';

function readCurrentGroup() {
  try {
    return localStorage.getItem(CURRENT_GROUP_KEY) || 'default';
  } catch {
    return 'default';
  }
}

function displayGroupName(group) {
  return group === 'default' ? DEFAULT_GROUP_DISPLAY_NAME : sanitizeForDisplay(group);
}

function countLabel(snapshot) {
  if (!snapshot) return 'unavailable';
  const m = snapshot.members?.length || 0;
  const e = snapshot.expenses?.length || 0;
  return `${m} member${m === 1 ? '' : 's'}, ${e} record${e === 1 ? '' : 's'}`;
}

function balanceStatus(balance) {
  const cents = toCents(balance);
  if (cents === 0) return 'Settled';
  return cents > 0 ? 'Owed' : 'Owes';
}

function App() {
  const [currentGroup, setCurrentGroup] = useState(readCurrentGroup);

  const githubSync = useGitHubSync();
  const appState = useAppState(currentGroup, githubSync);
  const isGroupLoading = appState.isGroupLoading;

  const [showSettings, setShowSettings] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentModalData, setPaymentModalData] = useState({ from: '', to: '', amount: '', suggestedAmount: '' });
  const [showEditExpense, setShowEditExpense] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [activeTab, setActiveTab] = useState('balances');
  const [resolvingGroup, setResolvingGroup] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const selectGroup = (groupName) => {
    setCurrentGroup(groupName);
    try {
      localStorage.setItem(CURRENT_GROUP_KEY, groupName);
    } catch {
      // Non-critical preference.
    }
  };

  // Switch group (useAppState effect is the single, race-safe loader)
  const switchGroup = (groupName) => {
    if (groupName === currentGroup) return;
    selectGroup(groupName);
  };

  // A group deleted elsewhere must never be re-initialized: fall back first.
  useEffect(() => {
    if (githubSync.groupsReady && !githubSync.groups.includes(currentGroup)) {
      selectGroup('default');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [githubSync.groupsReady, githubSync.groups, currentGroup]);

  // Connect: validate first, keep the previous config if anything structural fails.
  const connectGitHub = async (config, { allowPublic = false } = {}) => {
    const meta = await githubSync.validateConnection(config);
    if (!meta.isPrivate && !allowPublic) {
      const error = new Error(
        `${meta.fullName} is a PUBLIC repository. Anyone could read your groups and transactions.`
      );
      error.code = 'PUBLIC_REPO';
      throw error;
    }

    const sameDestination = connectionKeyFor(config) === githubSync.connectionKey;
    if (
      !sameDestination &&
      githubSync.isConnected &&
      githubSync.hasUnsyncedChanges() &&
      !confirm('You have changes that have not been uploaded to the current repository. Switching repositories will leave them behind. Continue?')
    ) {
      const error = new Error('Connection cancelled');
      error.code = 'CANCELLED';
      throw error;
    }

    const previous = githubSync.githubConfig;
    githubSync.saveGitHubConfig({ token: config.token, repo: meta.repo, branch: meta.branch });

    let loadedGroups;
    try {
      loadedGroups = await githubSync.loadGroups({ strict: true });
    } catch (error) {
      if (!sameDestination) {
        githubSync.saveGitHubConfig(previous);
        githubSync.loadGroups().catch(() => {});
      }
      throw error;
    }

    const targetGroup = loadedGroups.includes(currentGroup) ? currentGroup : 'default';
    if (targetGroup !== currentGroup) selectGroup(targetGroup);

    try {
      await appState.loadData({ group: targetGroup, strict: true });
    } catch (error) {
      throw new Error(`Connected, but loading "${displayGroupName(targetGroup)}" failed: ${error.message}`);
    }
  };

  const disconnectGitHub = () => {
    if (
      githubSync.hasUnsyncedChanges() &&
      !confirm('Some changes have not been uploaded to GitHub yet. They stay on this device, but disconnecting stops them from syncing. Disconnect anyway?')
    ) {
      return false;
    }
    githubSync.disconnect();
    return true;
  };

  // Export to Excel (xlsx is loaded on demand to keep the initial bundle small)
  const exportToExcel = async () => {
    if (appState.expenses.length === 0) {
      alert('No expenses to export');
      return;
    }

    let XLSX;
    try {
      XLSX = await import('xlsx');
    } catch (error) {
      alert('❌ Could not load the Excel exporter: ' + error.message);
      return;
    }

    const workbook = XLSX.utils.book_new();
    const normalExpenses = appState.expenses.filter(e => e.type !== 'payment');
    const payments = appState.expenses.filter(e => e.type === 'payment');

    const expensesData = normalExpenses.map(e => ({
      'Date': formatDateForExport(e.date),
      'Description': e.description,
      'Amount': e.amount,
      'Paid By': e.paidBy,
      'Split Between': e.splitBetween.join(', '),
      'Split Details': Object.entries(e.splits).map(([k, v]) => `${k}: $${v.toFixed(2)}`).join('; ')
    }));

    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(expensesData), 'Expenses');

    if (payments.length > 0) {
      const paymentsData = payments.map(p => ({
        'Date': formatDateForExport(p.date),
        'From': p.paidBy,
        'To': p.splitBetween[0] || '',
        'Amount': p.amount
      }));
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(paymentsData), 'Payments');
    }

    const balances = calculateBalances(appState.members, appState.expenses);
    const balancesData = Object.entries(balances).map(([member, balance]) => ({
      'Member': member,
      'Balance': toCents(balance) === 0 ? 0 : balance,
      'Status': balanceStatus(balance)
    }));
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(balancesData), 'Balances');

    const settlements = calculateSettlements(appState.members, appState.expenses);
    if (settlements.length > 0) {
      const settlementsData = settlements.map(s => ({ 'From': s.from, 'To': s.to, 'Amount': s.amount }));
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(settlementsData), 'Settlements');
    }

    const total = calculateTotalSpending(appState.expenses);
    const summaryData = [
      { 'Metric': 'Total Spending', 'Value': `$${total.toFixed(2)}` },
      { 'Metric': 'Number of Expenses', 'Value': normalExpenses.length },
      { 'Metric': 'Number of Payments', 'Value': payments.length },
      { 'Metric': 'Number of Members', 'Value': appState.members.length },
      { 'Metric': 'Export Date', 'Value': new Date().toLocaleString() }
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(summaryData), 'Summary');

    XLSX.writeFile(workbook, `splitter_export_${toDateInputValue(new Date())}.xlsx`);
  };

  // Manual Sync: refresh groups, flush pending edits (awaiting in-flight writes), then pull.
  const syncFromGitHub = async () => {
    if (!githubSync.isConnected) {
      setShowSettings(true);
      return;
    }
    if (isSyncing) return;

    setIsSyncing(true);
    try {
      const loadedGroups = await githubSync.loadGroups({ strict: true });
      if (!loadedGroups.includes(currentGroup)) {
        selectGroup('default');
        alert(`ℹ️ "${displayGroupName(currentGroup)}" was deleted on another device. Switched to ${DEFAULT_GROUP_DISPLAY_NAME}.`);
        return;
      }

      const result = await appState.loadData({ group: currentGroup, strict: true });
      if (result.stale) {
        alert('ℹ️ The active group changed during sync. Press Sync again to refresh it.');
      } else if (result.source === 'github') {
        alert('✅ Synced from GitHub!');
      } else if (result.source === 'pending') {
        alert('⏳ Local changes are still waiting to be uploaded. Check the sync status and try again.');
      } else {
        alert('ℹ️ Loaded from local storage.');
      }
    } catch (error) {
      alert('❌ Sync failed: ' + error.message);
    } finally {
      setIsSyncing(false);
    }
  };

  const retryGroupSync = async (group) => {
    try {
      await githubSync.flushPendingSync(group);
    } catch (error) {
      alert('❌ Sync failed: ' + error.message);
    }
  };

  const handleResolveConflict = async (group, choice) => {
    if (
      choice === 'remote' &&
      !confirm(`Discard your local changes to "${displayGroupName(group)}" and use the GitHub copy?`)
    ) {
      return;
    }
    if (
      choice === 'local' &&
      !confirm(`Overwrite the GitHub copy of "${displayGroupName(group)}" with your local version?`)
    ) {
      return;
    }
    setResolvingGroup(group);
    try {
      await appState.resolveConflict(group, choice);
    } catch (error) {
      alert('❌ Could not resolve conflict: ' + error.message);
    } finally {
      setResolvingGroup(null);
    }
  };

  // Group lifecycle (serialized inside the sync engine)
  const handleCreateGroup = (name) => githubSync.createGroup(name);

  const handleDeleteGroup = async (name) => {
    try {
      await githubSync.deleteGroup(name);
    } finally {
      // If groups.json no longer lists it (even on partial failure), leave it.
      if (currentGroup === name && !githubSync.engine.getSnapshot().groups.includes(name)) {
        selectGroup('default');
      }
    }
  };

  // Apply one complete next snapshot (no-op while the group is loading)
  const commit = (newMembers, newExpenses, message) => {
    if (isGroupLoading) return;
    // Storage failures surface through githubSync.storageError (banner).
    appState.commit(newMembers, newExpenses, message);
  };

  const handleClearAllData = () => {
    if (isGroupLoading) return;
    if (!confirm(`Clear all data for "${displayGroupName(currentGroup)}"? This cannot be undone.`)) return;
    appState.clearAllData();
  };

  // Open payment modal (suggestedAmount = full balance when recording partial)
  const openPaymentModal = (from = '', to = '', amount = '', suggestedAmount = '') => {
    if (isGroupLoading) return;
    setPaymentModalData({ from, to, amount, suggestedAmount: suggestedAmount || amount });
    setShowPaymentModal(true);
  };

  const openEditExpense = (expenseId) => {
    if (isGroupLoading) return;
    const expense = appState.expenses.find(e => e.id === expenseId);
    if (expense) {
      setEditingExpense(expense);
      setShowEditExpense(true);
    }
  };

  const storageProblem = githubSync.storageError;

  return (
    <div className="container">
      <Header
        groups={githubSync.groups}
        currentGroup={currentGroup}
        onGroupChange={switchGroup}
        onShowGroupModal={() => setShowGroupModal(true)}
        onShowPaymentModal={() => openPaymentModal()}
        onShowSettings={() => setShowSettings(true)}
        isLoading={isGroupLoading && !appState.loadError}
        actionsDisabled={isGroupLoading}
        groupSelectDisabled={githubSync.groupOpBusy}
      />

      {githubSync.conflicts.map(conflict => (
        <div key={`conflict-${conflict.group}`} className="banner banner-conflict" role="alert">
          <div className="banner-text">
            <strong>⚠️ Sync conflict in “{displayGroupName(conflict.group)}”.</strong>{' '}
            It changed on GitHub since your last sync. Automatic sync is paused until you choose.
            <span className="banner-detail">
              This device: {countLabel(conflict.local)} · GitHub: {conflict.remoteExists ? countLabel(conflict.remote) : 'file missing'}
              {conflict.error ? ` (${conflict.error})` : ''}
            </span>
          </div>
          <div className="banner-actions">
            <button
              className="btn btn-small btn-primary"
              disabled={resolvingGroup === conflict.group}
              onClick={() => handleResolveConflict(conflict.group, 'local')}
            >
              Keep Local
            </button>
            <button
              className="btn btn-small btn-secondary"
              disabled={resolvingGroup === conflict.group || !conflict.remoteUsable}
              onClick={() => handleResolveConflict(conflict.group, 'remote')}
            >
              Use Remote
            </button>
            <button
              className="btn btn-small btn-success"
              disabled={resolvingGroup === conflict.group || !conflict.remoteUsable}
              onClick={() => handleResolveConflict(conflict.group, 'merge')}
            >
              Merge
            </button>
          </div>
        </div>
      ))}

      {githubSync.syncErrors.map(err => (
        <div key={`sync-error-${err.group}`} className="banner banner-error" role="alert">
          <div className="banner-text">
            <strong>❌ Sync problem in “{displayGroupName(err.group)}”:</strong> {err.message}
            <span className="banner-detail">Your changes are saved on this device and have not been lost.</span>
          </div>
          {!err.retrying && (
            <div className="banner-actions">
              <button className="btn btn-small btn-primary" onClick={() => retryGroupSync(err.group)}>
                Retry
              </button>
            </div>
          )}
        </div>
      ))}

      {storageProblem && (
        <div className="banner banner-error" role="alert">
          <div className="banner-text">
            <strong>❌ Storage problem:</strong> {storageProblem}
            <span className="banner-detail">Free up browser storage or export your data to avoid losing changes on reload.</span>
          </div>
        </div>
      )}

      {githubSync.groupsError && (
        <div className="banner banner-error" role="alert">
          <div className="banner-text">
            <strong>⚠️</strong> {githubSync.groupsError}
          </div>
          <div className="banner-actions">
            <button className="btn btn-small btn-primary" onClick={() => githubSync.loadGroups()}>
              Retry
            </button>
          </div>
        </div>
      )}

      {appState.loadError && (
        <div className="banner banner-error" role="alert">
          <div className="banner-text">
            <strong>⚠️</strong> {appState.loadError}
          </div>
          <div className="banner-actions">
            <button
              className="btn btn-small btn-primary"
              onClick={() => appState.loadData({ group: currentGroup }).catch(() => {})}
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {isGroupLoading && !appState.loadError && (
        <div className="loading-indicator" role="status" aria-live="polite">
          <span className="loading-spinner" aria-hidden="true" />
          Loading {displayGroupName(currentGroup)}…
        </div>
      )}

      {showSettings && (
        <SettingsModal
          githubConfig={githubSync.githubConfig}
          isConnected={githubSync.isConnected}
          onConnect={connectGitHub}
          onDisconnect={disconnectGitHub}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showGroupModal && (
        <GroupModal
          groups={githubSync.groups}
          currentGroup={currentGroup}
          busy={githubSync.groupOpBusy}
          onClose={() => setShowGroupModal(false)}
          onCreateGroup={handleCreateGroup}
          onDeleteGroup={handleDeleteGroup}
          switchGroup={switchGroup}
        />
      )}

      {showPaymentModal && (
        <PaymentModal
          members={appState.members}
          paymentData={paymentModalData}
          onClose={() => setShowPaymentModal(false)}
          onRecordPayment={(expense) => {
            commit(
              appState.members,
              [expense, ...appState.expenses],
              `Payment: ${expense.paidBy} paid ${expense.splitBetween[0]} $${expense.amount.toFixed(2)}`
            );
          }}
        />
      )}

      {showEditExpense && editingExpense && (
        <EditExpenseModal
          expense={editingExpense}
          members={appState.members}
          onClose={() => {
            setShowEditExpense(false);
            setEditingExpense(null);
          }}
          onSave={(updatedExpense) => {
            const newExpenses = appState.expenses.map(e =>
              e.id === updatedExpense.id ? updatedExpense : e
            );
            commit(
              appState.members,
              newExpenses,
              `Edit expense: ${editingExpense.description} → ${updatedExpense.description} ($${updatedExpense.amount.toFixed(2)})`
            );
          }}
        />
      )}

      <div className="main-grid">
        <div className={`left-column${isGroupLoading ? ' is-busy' : ''}`} aria-busy={isGroupLoading}>
          <MembersList
            members={appState.members}
            disabled={isGroupLoading}
            onAddMember={(name) => {
              commit([...appState.members, name], appState.expenses, `Add member: ${name}`);
            }}
            onRemoveMember={(name) => {
              if (isGroupLoading) return;
              const hasExpenses = appState.expenses.some(
                e => e.paidBy === name || e.splitBetween.includes(name)
              );

              let newExpenses = appState.expenses;
              if (hasExpenses) {
                if (!confirm(`${name} has expenses. Removing them will also remove related expenses. Continue?`)) {
                  return;
                }
                newExpenses = appState.expenses.filter(
                  e => e.paidBy !== name && !e.splitBetween.includes(name)
                );
              }

              commit(appState.members.filter(m => m !== name), newExpenses, `Remove member: ${name}`);
            }}
          />

          <ExpenseForm
            members={appState.members}
            disabled={isGroupLoading}
            groupKey={currentGroup}
            onAddExpense={(expense) => {
              commit(
                appState.members,
                [expense, ...appState.expenses],
                `Add expense: ${expense.description} ($${expense.amount.toFixed(2)}) paid by ${expense.paidBy}`
              );
            }}
          />

          <section className="card card-compact export-card">
            <div className="export-buttons">
              <button onClick={exportToExcel} className="btn btn-success btn-small">
                📊 Export Excel
              </button>
              <button onClick={syncFromGitHub} className="btn btn-primary btn-small" disabled={isSyncing}>
                {isSyncing ? '⏳ Syncing…' : '🔄 Sync'}
              </button>
              <button onClick={handleClearAllData} className="btn btn-danger btn-small" disabled={isGroupLoading}>
                🗑️ Clear
              </button>
            </div>
          </section>
        </div>

        <div className="right-column">
          <section className="card">
            <div className="summary-tabs">
              <button
                className={`tab-btn ${activeTab === 'balances' ? 'active' : ''}`}
                onClick={() => setActiveTab('balances')}
              >
                ⚖️ Balances
              </button>
              <button
                className={`tab-btn ${activeTab === 'settlements' ? 'active' : ''}`}
                onClick={() => setActiveTab('settlements')}
              >
                💸 Settle Up
              </button>
            </div>

            {activeTab === 'balances' ? (
              <BalancesTab members={appState.members} expenses={appState.expenses} />
            ) : (
              <SettlementsTab
                members={appState.members}
                expenses={appState.expenses}
                onSettleUp={openPaymentModal}
                onPartialPayment={(from, to, fullAmount) => openPaymentModal(from, to, '', fullAmount)}
              />
            )}
          </section>

          <ExpensesList
            expenses={appState.expenses}
            members={appState.members}
            onDeleteExpense={(id) => {
              if (isGroupLoading) return;
              if (!confirm('Delete this expense?')) return;

              const expense = appState.expenses.find(e => e.id === id);
              commit(
                appState.members,
                appState.expenses.filter(e => e.id !== id),
                `Delete expense: ${expense?.description || 'Unknown'}`
              );
            }}
            onEditExpense={openEditExpense}
          />
        </div>
      </div>

      <SyncIndicator status={githubSync.syncStatus} />
    </div>
  );
}

export default App;
