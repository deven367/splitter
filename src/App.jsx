import { useState } from 'react';
import { useGitHubSync } from './hooks/useGitHubSync';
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
import * as XLSX from 'xlsx';
import { calculateBalances, calculateSettlements, calculateTotalSpending } from './utils/calculations';
import { DEFAULT_GROUP_DISPLAY_NAME, sanitizeForDisplay } from './utils/helpers';

function App() {
  const [currentGroup, setCurrentGroup] = useState(
    () => localStorage.getItem('splitter_current_group') || 'default'
  );

  const githubSync = useGitHubSync(currentGroup);
  const appState = useAppState(currentGroup, githubSync);

  const [showSettings, setShowSettings] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentModalData, setPaymentModalData] = useState({ from: '', to: '', amount: '', suggestedAmount: '' });
  const [showEditExpense, setShowEditExpense] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [activeTab, setActiveTab] = useState('balances');

  // Switch group (useAppState effect is the single, race-safe loader)
  const switchGroup = (groupName) => {
    if (groupName === currentGroup) return;

    setCurrentGroup(groupName);
    localStorage.setItem('splitter_current_group', groupName);
  };

  // Connect with exact submitted GitHub configuration
  const connectGitHub = async (config) => {
    githubSync.saveGitHubConfig(config);
    const loadedGroups = await githubSync.loadGroups(config, { strict: true });
    const targetGroup = Array.isArray(loadedGroups) && loadedGroups.includes(currentGroup)
      ? currentGroup
      : 'default';

    if (targetGroup !== currentGroup) {
      setCurrentGroup(targetGroup);
      localStorage.setItem('splitter_current_group', targetGroup);
    }

    await appState.loadData({ group: targetGroup, configOverride: config, strict: true });
  };

  // Export to Excel
  const exportToExcel = () => {
    if (appState.expenses.length === 0) {
      alert('No expenses to export');
      return;
    }

    const workbook = XLSX.utils.book_new();
    const normalExpenses = appState.expenses.filter(e => e.type !== 'payment');
    const payments = appState.expenses.filter(e => e.type === 'payment');

    const expensesData = normalExpenses.map(e => ({
      'Date': new Date(e.date).toLocaleDateString(),
      'Description': e.description,
      'Amount': e.amount,
      'Paid By': e.paidBy,
      'Split Between': e.splitBetween.join(', '),
      'Split Details': Object.entries(e.splits).map(([k, v]) => `${k}: $${v.toFixed(2)}`).join('; ')
    }));

    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(expensesData), 'Expenses');

    if (payments.length > 0) {
      const paymentsData = payments.map(p => ({
        'Date': new Date(p.date).toLocaleDateString(),
        'From': p.paidBy,
        'To': p.splitBetween[0] || '',
        'Amount': p.amount
      }));
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(paymentsData), 'Payments');
    }

    const balances = calculateBalances(appState.members, appState.expenses);
    const balancesData = Object.entries(balances).map(([member, balance]) => ({
      'Member': member,
      'Balance': balance,
      'Status': balance >= 0 ? 'Owed' : 'Owes'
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

    XLSX.writeFile(workbook, `splitter_export_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  // Sync from GitHub
  const syncFromGitHub = async () => {
    if (!githubSync.githubConfig.token || !githubSync.githubConfig.repo) {
      setShowSettings(true);
      return;
    }

    try {
      const result = await appState.loadData({ group: currentGroup, strict: true });
      if (result.source === 'github') {
        alert('✅ Synced from GitHub!');
      } else {
        alert('ℹ️ Loaded from local storage.');
      }
    } catch (error) {
      alert('❌ Sync failed: ' + error.message);
    }
  };

  // Handle clear all data
  const handleClearAllData = () => {
    const displayName = currentGroup === 'default'
      ? DEFAULT_GROUP_DISPLAY_NAME
      : sanitizeForDisplay(currentGroup);

    if (!confirm(`Clear all data for "${displayName}"? This cannot be undone.`)) return;

    appState.clearAllData();
  };

  // Open payment modal (suggestedAmount = full balance when recording partial)
  const openPaymentModal = (from = '', to = '', amount = '', suggestedAmount = '') => {
    setPaymentModalData({ from, to, amount, suggestedAmount: suggestedAmount || amount });
    setShowPaymentModal(true);
  };

  // Open edit expense modal
  const openEditExpense = (expenseId) => {
    const expense = appState.expenses.find(e => e.id === expenseId);
    if (expense) {
      setEditingExpense(expense);
      setShowEditExpense(true);
    }
  };

  return (
    <div className="container">
      <Header
        groups={githubSync.groups}
        currentGroup={currentGroup}
        onGroupChange={switchGroup}
        onShowGroupModal={() => setShowGroupModal(true)}
        onShowPaymentModal={() => openPaymentModal()}
        onShowSettings={() => setShowSettings(true)}
      />

      {showSettings && (
        <SettingsModal
          githubConfig={githubSync.githubConfig}
          onConnect={connectGitHub}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showGroupModal && (
        <GroupModal
          groups={githubSync.groups}
          currentGroup={currentGroup}
          onClose={() => setShowGroupModal(false)}
          onGroupsChange={(newGroups) => githubSync.setGroups(newGroups)}
          saveGroupsToGitHub={githubSync.saveGroupsToGitHub}
          switchGroup={switchGroup}
          deleteGroupDataFile={githubSync.deleteGroupDataFile}
        />
      )}

      {showPaymentModal && (
        <PaymentModal
          members={appState.members}
          paymentData={paymentModalData}
          onClose={() => setShowPaymentModal(false)}
          onRecordPayment={(expense) => {
            const newExpenses = [expense, ...appState.expenses];
            appState.setExpenses(newExpenses);
            githubSync.queueSync(
              appState.members,
              newExpenses,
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
            appState.setExpenses(newExpenses);
            githubSync.queueSync(
              appState.members,
              newExpenses,
              `Edit expense: ${editingExpense.description} → ${updatedExpense.description} ($${updatedExpense.amount.toFixed(2)})`
            );
          }}
        />
      )}

      <div className="main-grid">
        <div className="left-column">
          <MembersList
            members={appState.members}
            onAddMember={(name) => {
              const newMembers = [...appState.members, name];
              appState.setMembers(newMembers);
              githubSync.queueSync(newMembers, appState.expenses, `Add member: ${name}`);
            }}
            onRemoveMember={(name) => {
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

              const newMembers = appState.members.filter(m => m !== name);
              appState.setMembers(newMembers);
              if (newExpenses !== appState.expenses) {
                appState.setExpenses(newExpenses);
              }
              githubSync.queueSync(newMembers, newExpenses, `Remove member: ${name}`);
            }}
          />

          <ExpenseForm
            members={appState.members}
            onAddExpense={(expense) => {
              const newExpenses = [expense, ...appState.expenses];
              appState.setExpenses(newExpenses);
              githubSync.queueSync(
                appState.members,
                newExpenses,
                `Add expense: ${expense.description} ($${expense.amount.toFixed(2)}) paid by ${expense.paidBy}`
              );
            }}
          />

          <section className="card card-compact">
            <div className="export-buttons">
              <button onClick={exportToExcel} className="btn btn-success btn-small">
                📊 Export Excel
              </button>
              <button onClick={syncFromGitHub} className="btn btn-primary btn-small">
                🔄 Sync
              </button>
              <button onClick={handleClearAllData} className="btn btn-danger btn-small">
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
              if (!confirm('Delete this expense?')) return;

              const expense = appState.expenses.find(e => e.id === id);
              const newExpenses = appState.expenses.filter(e => e.id !== id);
              appState.setExpenses(newExpenses);
              githubSync.queueSync(
                appState.members,
                newExpenses,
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
