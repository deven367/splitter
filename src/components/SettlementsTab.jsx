import { calculateSettlements } from '../utils/calculations';
import { getMemberColorIndex, getMemberInitial } from '../utils/expenseDisplay';

function SettlementsTab({ members, expenses, onSettleUp, onPartialPayment }) {
  const settlements = calculateSettlements(members, expenses);

  if (settlements.length === 0) {
    return <p className="empty-state">Everyone is settled up! 🎉</p>;
  }

  return (
    <div className="settlements-list">
      {settlements.map((s, index) => (
        <div key={index} className="settlement-item">
          <div className="settlement-info">
            <span className="expense-member-pill">
              <span
                className={`member-avatar member-avatar-${getMemberColorIndex(s.from, members)}`}
                aria-hidden="true"
              >
                {getMemberInitial(s.from)}
              </span>
              {s.from}
            </span>
            <span className="arrow" aria-hidden="true">→</span>
            <span className="expense-member-pill">
              <span
                className={`member-avatar member-avatar-${getMemberColorIndex(s.to, members)}`}
                aria-hidden="true"
              >
                {getMemberInitial(s.to)}
              </span>
              {s.to}
            </span>
            <span className="settlement-amount">${s.amount.toFixed(2)}</span>
          </div>
          <div className="settlement-actions">
            <button
              onClick={() => onPartialPayment(s.from, s.to, s.amount)}
              className="btn btn-small btn-secondary"
              title="Record a partial payment"
            >
              Partial
            </button>
            <button
              onClick={() => onSettleUp(s.from, s.to, s.amount)}
              className="btn btn-small btn-success"
            >
              Mark Paid
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export default SettlementsTab;
