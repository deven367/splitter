import { useState, useEffect, useRef } from 'react';
import {
  buildEditedSplits,
  fromCents,
  getInitialEditSplitState,
  getSplitAllocationStatus,
  toCents
} from '../utils/calculations';
import { fromDateInputValue, toDateInputValue } from '../utils/expenseDisplay';

function EditExpenseModal({ expense, members, onClose, onSave }) {
  const [description, setDescription] = useState(expense.description);
  const [amount, setAmount] = useState(expense.amount);
  const [date, setDate] = useState(() => toDateInputValue(expense.date));
  const [paidBy, setPaidBy] = useState(expense.paidBy);
  const [splitType, setSplitType] = useState('equal');
  const [splitBetween, setSplitBetween] = useState(new Set(expense.splitBetween));
  const [customSplits, setCustomSplits] = useState({});
  const [percentageSplits, setPercentageSplits] = useState({});

  useEffect(() => {
    const initial = getInitialEditSplitState(expense);
    setDate(toDateInputValue(expense.date));
    setSplitType(initial.splitType);
    setCustomSplits(initial.customSplits);
    setPercentageSplits(initial.percentageSplits);
  }, [expense]);

  const handleSplitToggle = (member) => {
    const newSplit = new Set(splitBetween);
    if (newSplit.has(member)) {
      newSplit.delete(member);
    } else {
      newSplit.add(member);
    }
    setSplitBetween(newSplit);
  };

  const handleSave = () => {
    if (!description.trim()) { alert('Please enter a description'); return; }
    if (!paidBy) { alert('Please select who paid'); return; }
    if (splitBetween.size === 0) { alert('Please select at least one person to split with'); return; }

    const splitBetweenArray = Array.from(splitBetween);
    const result = buildEditedSplits(expense, {
      amount,
      splitType,
      splitBetween: splitBetweenArray,
      customSplits,
      percentageSplits
    });

    if (result.error) {
      alert(result.error);
      return;
    }

    const updatedExpense = {
      ...expense,
      description: description.trim(),
      amount: fromCents(toCents(amount)),
      paidBy,
      splitBetween: splitBetweenArray,
      splits: result.splits,
      splitType: result.splitType,
      date: fromDateInputValue(date, expense.date)
    };

    if (result.percentages) {
      updatedExpense.percentages = result.percentages;
    } else {
      delete updatedExpense.percentages;
    }

    onSave(updatedExpense);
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

  const selectedMembers = Array.from(splitBetween);
  const allocationStatus = getSplitAllocationStatus({
    amount,
    splitType,
    splitBetween: selectedMembers,
    customSplits,
    percentageSplits
  });

  return (
    <div
      className="modal"
      onMouseDown={(event) => { backdropMouseDown.current = event.target === event.currentTarget; }}
      onClick={handleModalClick}
    >
      <div className="modal-content modal-content-wide">
        <h2>✏️ Edit Expense</h2>
        <div className="expense-form">
          <div className="form-row-inline">
            <div className="form-field">
              <label>Description</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g., Dinner"
              />
            </div>
            <div className="form-field form-field-small">
              <label>Amount</label>
              <input
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                step="0.01"
                min="0.01"
              />
            </div>
          </div>
          <div className="form-row-inline">
            <div className="form-field">
              <label>Paid by</label>
              <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
                <option value="">Select...</option>
                {members.map(member => (
                  <option key={member} value={member}>{member}</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Split Type</label>
              <select value={splitType} onChange={(e) => setSplitType(e.target.value)}>
                <option value="equal">Equal</option>
                <option value="percentage">Percentage</option>
                <option value="custom">Custom</option>
              </select>
            </div>
            <div className="form-field form-field-date">
              <label>Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>
          <div className="form-row">
            <label>Split between</label>
            <div className="checkbox-group">
              {members.map(member => (
                <div key={member} className="checkbox-item">
                  <input
                    type="checkbox"
                    id={`edit_split_${member}`}
                    checked={splitBetween.has(member)}
                    onChange={() => handleSplitToggle(member)}
                  />
                  <label htmlFor={`edit_split_${member}`}>{member}</label>
                </div>
              ))}
            </div>
          </div>

          {splitType === 'custom' && (
            <div className="form-row">
              <div className="split-header-row">
                <label>Custom Amounts</label>
                {allocationStatus && (
                  <span className={`allocation-pill allocation-pill-${allocationStatus.status}`}>
                    {allocationStatus.label}
                  </span>
                )}
              </div>
              <div className="custom-split-grid">
                {selectedMembers.map(member => (
                  <div key={member} className="custom-split-input">
                    <label>{member}</label>
                    <input
                      type="number"
                      value={Object.hasOwn(customSplits, member) ? customSplits[member] : ''}
                      onChange={(e) => setCustomSplits({ ...customSplits, [member]: e.target.value })}
                      placeholder="0.00"
                      step="0.01"
                      min="0"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {splitType === 'percentage' && (
            <div className="form-row">
              <div className="split-header-row">
                <label>Percentage Split</label>
                {allocationStatus && (
                  <span className={`allocation-pill allocation-pill-${allocationStatus.status}`}>
                    {allocationStatus.label}
                  </span>
                )}
              </div>
              <div className="custom-split-grid">
                {selectedMembers.map(member => (
                  <div key={member} className="custom-split-input">
                    <label>{member}</label>
                    <input
                      type="number"
                      value={Object.hasOwn(percentageSplits, member) ? percentageSplits[member] : ''}
                      onChange={(e) => setPercentageSplits({ ...percentageSplits, [member]: e.target.value })}
                      placeholder="0"
                      step="0.01"
                      min="0"
                      max="100"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="modal-buttons">
            <button onClick={handleSave} className="btn btn-primary">Save Changes</button>
            <button onClick={onClose} className="btn btn-secondary">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default EditExpenseModal;
