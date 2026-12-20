import { useState, useEffect, useRef } from 'react';
import { fromCents, validateExpenseAmount } from '../utils/calculations';
import { toDateInputValue } from '../utils/expenseDisplay';

function PaymentModal({ members, paymentData, onClose, onRecordPayment }) {
  const [from, setFrom] = useState(paymentData.from);
  const [to, setTo] = useState(paymentData.to);
  const [amount, setAmount] = useState(paymentData.amount);
  const suggestedAmount = paymentData.suggestedAmount;

  useEffect(() => {
    setFrom(paymentData.from);
    setTo(paymentData.to);
    setAmount(paymentData.amount);
  }, [paymentData]);

  const handleRecordPayment = () => {
    if (!from || !to) {
      alert('Please select both payer and payee');
      return;
    }
    if (from === to) {
      alert('Payer and payee cannot be the same person');
      return;
    }
    const { amountCents, error } = validateExpenseAmount(amount);
    if (error) {
      alert(error);
      return;
    }

    const amountNum = fromCents(amountCents);

    const expense = {
      id: Date.now(),
      description: 'Payment',
      amount: amountNum,
      paidBy: from,
      splitBetween: [to],
      splits: { [to]: amountNum },
      date: toDateInputValue(),
      type: 'payment'
    };

    onRecordPayment(expense);
    onClose();
  };

  const backdropMouseDown = useRef(false);
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleModalClick = (event) => {
    const close = backdropMouseDown.current && event.target === event.currentTarget;
    backdropMouseDown.current = false;
    if (close) onClose();
  };

  return (
    <div
      className="modal"
      onMouseDown={(event) => { backdropMouseDown.current = event.target === event.currentTarget; }}
      onClick={handleModalClick}
    >
      <div className="modal-content">
        <h2>💸 Record Payment</h2>
        <div className="expense-form">
          <div className="form-row">
            <label>Payer</label>
            <select value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">Select...</option>
              {members.map(member => (
                <option key={member} value={member}>{member}</option>
              ))}
            </select>
          </div>
          <div className="form-row">
            <label>Payee</label>
            <select value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Select...</option>
              {members.map(member => (
                <option key={member} value={member}>{member}</option>
              ))}
            </select>
          </div>
          {suggestedAmount && (
            <p className="payment-balance-hint">
              Balance owed: ${Number(suggestedAmount).toFixed(2)}
              <button
                type="button"
                className="link-btn"
                onClick={() => setAmount(Number(suggestedAmount).toFixed(2))}
              >
                Use full balance
              </button>
            </p>
          )}
          <div className="form-row">
            <label>Amount</label>
            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={suggestedAmount ? `Enter full or partial amount` : '0.00'}
              step="0.01"
              min="0.01"
            />
          </div>
          <div className="modal-buttons">
            <button onClick={handleRecordPayment} className="btn btn-primary">Record Payment</button>
            <button onClick={onClose} className="btn btn-secondary">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default PaymentModal;
