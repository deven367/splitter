import { useState } from 'react';
import { calculateTotalSpending } from '../utils/calculations';
import {
  filterExpenses,
  formatExpenseDateBadge,
  getExpenseSplitSummary,
  getMemberColorIndex,
  getMemberInitial,
  toDateInputValue
} from '../utils/expenseDisplay';

function ExpensesList({ expenses, members = [], onDeleteExpense, onEditExpense }) {
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [hidePayments, setHidePayments] = useState(false);

  const total = calculateTotalSpending(expenses);
  const expenseCount = expenses.filter(e => e.type !== 'payment').length;
  const hasPayments = expenses.some(e => e.type === 'payment');
  const visibleExpenses = filterExpenses(expenses, { query: searchQuery, hidePayments });
  const isFiltered = Boolean(searchQuery.trim()) || hidePayments;

  const toggleExpanded = (id) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <section className="card">
      <h2>
        📋 Expenses
        {expenseCount > 0 && (
          <span className="total-badge" title="Total spending (excludes settlement payments)">
            ${total.toFixed(2)}
          </span>
        )}
      </h2>
      {expenses.length > 0 && (
        <div className="expenses-filter-bar">
          <div className="expenses-search-wrap">
            <input
              type="text"
              className="expenses-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by description or person..."
              aria-label="Filter expenses"
            />
            {searchQuery && (
              <button
                type="button"
                className="expenses-search-clear"
                aria-label="Clear filter"
                onClick={() => setSearchQuery('')}
              >
                ✕
              </button>
            )}
          </div>
          {hasPayments && (
            <button
              type="button"
              className={`expenses-filter-toggle ${hidePayments ? 'active' : ''}`}
              aria-pressed={hidePayments}
              onClick={() => setHidePayments(prev => !prev)}
            >
              {hidePayments ? 'Payments hidden' : 'Hide payments'}
            </button>
          )}
        </div>
      )}
      <div className="expenses-list">
        {expenses.length === 0 ? (
          <p className="empty-state">No expenses yet.</p>
        ) : visibleExpenses.length === 0 ? (
          <p className="empty-state">
            No matching expenses.{' '}
            {isFiltered && (
              <button
                type="button"
                className="link-reset-btn"
                onClick={() => {
                  setSearchQuery('');
                  setHidePayments(false);
                }}
              >
                Reset filters
              </button>
            )}
          </p>
        ) : (
          visibleExpenses.map(expense => {
            const isPayment = expense.type === 'payment';
            const calendarDate = toDateInputValue(expense.date ?? '');
            const dateBadge = formatExpenseDateBadge(calendarDate);
            const summary = getExpenseSplitSummary(expense, members);
            const isExpanded = summary.expandable && expandedIds.has(expense.id);
            const payerColorIdx = getMemberColorIndex(expense.paidBy, members);
            const payeeColorIdx = summary.targetMember
              ? getMemberColorIndex(summary.targetMember, members)
              : 0;
            const showArrow = summary.kind === 'equal' || summary.kind === 'custom' || summary.kind === 'payment';

            const rowMainContent = (
              <>
                <div className="expense-left">
                  <time
                    className="expense-date-badge"
                    dateTime={calendarDate || undefined}
                    title={dateBadge.fullDate || undefined}
                    aria-label={dateBadge.fullDate || undefined}
                  >
                    <span className="expense-date-month">{dateBadge.month}</span>
                    <span className="expense-date-day">{dateBadge.day}</span>
                    {dateBadge.year && (
                      <span className="expense-date-year">{dateBadge.year}</span>
                    )}
                  </time>
                  <div className="expense-info">
                    <h4>{isPayment ? '💸 Payment' : expense.description}</h4>
                    <div className="expense-meta-flow">
                      <span className="expense-member-pill">
                        <span className={`member-avatar member-avatar-${payerColorIdx}`} aria-hidden="true">
                          {getMemberInitial(expense.paidBy)}
                        </span>
                        {expense.paidBy}
                      </span>
                      <span className="expense-meta-verb">{summary.verb}</span>
                      {showArrow && (
                        <span className="expense-meta-arrow" aria-hidden="true">→</span>
                      )}
                      {isPayment && summary.targetMember ? (
                        <span className="expense-member-pill">
                          <span className={`member-avatar member-avatar-${payeeColorIdx}`} aria-hidden="true">
                            {getMemberInitial(summary.targetMember)}
                          </span>
                          {summary.targetMember}
                        </span>
                      ) : summary.badgeText ? (
                        <span className={`expense-split-badge expense-split-badge-${summary.badgeVariant}`}>
                          {summary.badgeText}
                        </span>
                      ) : null}
                      {summary.expandable && (
                        <span
                          className={`expense-expand-chevron ${isExpanded ? 'open' : ''}`}
                          aria-hidden="true"
                        >
                          ▾
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="expense-amount">${expense.amount.toFixed(2)}</div>
              </>
            );

            return (
              <div
                key={expense.id}
                className={`expense-item ${isPayment ? 'payment-item' : ''} ${isExpanded ? 'expanded' : ''}`}
              >
                <div className="expense-row">
                  {summary.expandable ? (
                    <button
                      type="button"
                      className="expense-trigger"
                      aria-expanded={isExpanded}
                      onClick={() => toggleExpanded(expense.id)}
                    >
                      {rowMainContent}
                    </button>
                  ) : (
                    <div className="expense-trigger expense-trigger-static">
                      {rowMainContent}
                    </div>
                  )}
                  <div className="expense-actions">
                    {!isPayment && (
                      <button
                        type="button"
                        className="edit-btn"
                        title="Edit expense"
                        aria-label={`Edit ${expense.description}`}
                        onClick={() => onEditExpense(expense.id)}
                      >
                        ✎
                      </button>
                    )}
                    <button
                      type="button"
                      title={isPayment ? 'Delete payment' : 'Delete expense'}
                      aria-label={`Delete ${isPayment ? 'payment' : expense.description}`}
                      onClick={() => onDeleteExpense(expense.id)}
                    >
                      ✕
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="expense-breakdown">
                    {summary.breakdown.map(entry => (
                      <div key={entry.member} className="expense-breakdown-row">
                        <span className="expense-breakdown-member">
                          <span
                            className={`member-avatar member-avatar-${getMemberColorIndex(entry.member, members)}`}
                            aria-hidden="true"
                          >
                            {getMemberInitial(entry.member)}
                          </span>
                          <strong>{entry.member}</strong>
                          {entry.isPayer && (
                            <span className="expense-breakdown-paid">
                              (paid ${expense.amount.toFixed(2)})
                            </span>
                          )}
                        </span>
                        <span className="expense-breakdown-share">
                          {entry.roleLabel} <strong>${entry.amount.toFixed(2)}</strong>
                          <span className="expense-breakdown-pct">· {entry.percent}%</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}

export default ExpensesList;
