import { useState, useEffect, useRef } from 'react';
import { buildSplits, fromCents, getSplitAllocationStatus, toCents } from '../utils/calculations';
import { fromDateInputValue, toDateInputValue } from '../utils/expenseDisplay';

function ExpenseForm({ groupKey, ...props }) {
  return <ExpenseDraft key={groupKey} {...props} />;
}

function ExpenseDraft({ members, onAddExpense, disabled = false }) {
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => toDateInputValue());
  const [paidBy, setPaidBy] = useState('');
  const [splitType, setSplitType] = useState('equal');
  const [splitBetween, setSplitBetween] = useState(() => new Set(members));
  const [customSplits, setCustomSplits] = useState({});
  const [percentageSplits, setPercentageSplits] = useState({});

  const previousMembers = useRef(members);
  useEffect(() => {
    const previous = new Set(previousMembers.current);
    const current = new Set(members);
    const added = members.filter(member => !previous.has(member));
    previousMembers.current = members;
    if (added.length === 0 && previous.size === current.size) return;

    setSplitBetween(selected => new Set([
      ...Array.from(selected).filter(member => current.has(member)),
      ...added
    ]));
    setPaidBy(payer => current.has(payer) ? payer : '');
    const keepCurrentMembers = splits => Object.fromEntries(
      Object.entries(splits).filter(([member]) => current.has(member))
    );
    setCustomSplits(keepCurrentMembers);
    setPercentageSplits(keepCurrentMembers);
  }, [members]);

  const handleSplitToggle = (member) => {
    const newSplit = new Set(splitBetween);
    if (newSplit.has(member)) {
      newSplit.delete(member);
    } else {
      newSplit.add(member);
    }
    setSplitBetween(newSplit);
  };

  const handleAddExpense = () => {
    if (disabled) return;
    if (!description.trim()) { alert('Please enter a description'); return; }
    if (!paidBy) { alert('Please select who paid'); return; }
    if (splitBetween.size === 0) { alert('Please select at least one person to split with'); return; }

    const splitBetweenArray = Array.from(splitBetween);
    const result = buildSplits({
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

    const expense = {
      id: Date.now(),
      description: description.trim(),
      amount: fromCents(toCents(amount)),
      paidBy,
      splitBetween: splitBetweenArray,
      splits: result.splits,
      splitType: result.splitType,
      ...(result.percentages ? { percentages: result.percentages } : {}),
      date: fromDateInputValue(date)
    };

    onAddExpense(expense);

    setDescription('');
    setAmount('');
    setDate(toDateInputValue());
    setSplitType('equal');
    setCustomSplits({});
    setPercentageSplits({});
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
    <section className="card">
      <h2>➕ Add Expense</h2>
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
                  id={`split_${member}`}
                  checked={splitBetween.has(member)}
                  onChange={() => handleSplitToggle(member)}
                />
                <label htmlFor={`split_${member}`}>{member}</label>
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

        <button onClick={handleAddExpense} disabled={disabled} className="btn btn-primary btn-full">Add Expense</button>
      </div>
    </section>
  );
}

export default ExpenseForm;
