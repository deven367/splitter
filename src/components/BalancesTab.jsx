import { calculateBalanceCents, fromCents } from '../utils/calculations';
import { getMemberColorIndex, getMemberInitial } from '../utils/expenseDisplay';

function BalancesTab({ members, expenses }) {
  if (members.length === 0 || expenses.length === 0) {
    return <p className="empty-state">Add members and expenses to see balances.</p>;
  }

  const balances = calculateBalanceCents(members, expenses);

  return (
    <div className="balances-list">
      {Object.entries(balances).map(([member, cents]) => {
        const isSettled = cents === 0;
        const isPositive = cents >= 1;
        const className = isSettled ? 'settled' : isPositive ? 'positive' : 'negative';
        const formatted = isSettled
          ? '$0.00'
          : `${isPositive ? '+' : '-'}$${fromCents(Math.abs(cents)).toFixed(2)}`;
        const statusText = isSettled ? 'settled up' : isPositive ? 'is owed' : 'owes';

        return (
          <div key={member} className="balance-item">
            <span className="balance-member">
              <span
                className={`member-avatar member-avatar-${getMemberColorIndex(member, members)}`}
                aria-hidden="true"
              >
                {getMemberInitial(member)}
              </span>
              <span className="name">{member}</span>
            </span>
            <span className="balance-right">
              <span className="balance-status">{statusText}</span>
              <span className={`amount ${className}`}>{formatted}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default BalancesTab;
