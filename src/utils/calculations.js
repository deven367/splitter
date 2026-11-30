/**
 * Round a currency number to two decimal places without floating-point drift.
 */
export function roundCurrency(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/**
 * Sum spending across normal expenses, excluding settlement payments.
 */
export function calculateTotalSpending(expenses) {
  return roundCurrency(
    expenses.reduce((sum, expense) => (
      expense.type === 'payment' ? sum : sum + (Number(expense.amount) || 0)
    ), 0)
  );
}

/**
 * Calculate balances for all members.
 */
export function calculateBalances(members, expenses) {
  const balances = {};
  members.forEach(member => { balances[member] = 0; });

  expenses.forEach(expense => {
    balances[expense.paidBy] += expense.amount;
    Object.entries(expense.splits).forEach(([member, splitAmount]) => {
      balances[member] -= splitAmount;
    });
  });

  return balances;
}

/**
 * Calculate settlements to minimize transactions.
 */
export function calculateSettlements(members, expenses) {
  const balances = calculateBalances(members, expenses);
  const settlements = [];

  const debtors = [];
  const creditors = [];

  Object.entries(balances).forEach(([member, balance]) => {
    if (balance < -0.01) debtors.push({ name: member, amount: -balance });
    else if (balance > 0.01) creditors.push({ name: member, amount: balance });
  });

  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const settleAmount = Math.min(debtor.amount, creditor.amount);

    if (settleAmount > 0.01) {
      settlements.push({
        from: debtor.name,
        to: creditor.name,
        amount: Math.round(settleAmount * 100) / 100
      });
    }

    debtor.amount -= settleAmount;
    creditor.amount -= settleAmount;

    if (debtor.amount < 0.01) i++;
    if (creditor.amount < 0.01) j++;
  }

  return settlements;
}

/**
 * Calculate splits from percentages.
 */
export function calculatePercentageSplits(amount, splitBetween, getPercentageFn) {
  let totalPercentage = 0;
  const percentages = {};
  const splits = {};

  splitBetween.forEach(member => {
    const percentage = getPercentageFn(member);
    if (!Number.isFinite(percentage) || percentage < 0) {
      percentages[member] = NaN;
    } else {
      percentages[member] = percentage;
      totalPercentage += percentage;
    }
  });

  if (Object.values(percentages).some(p => Number.isNaN(p))) {
    return { error: 'Percentages must be valid non-negative numbers' };
  }

  if (Math.abs(totalPercentage - 100) > 0.01) {
    return { error: `Percentages must sum to 100% (currently ${totalPercentage.toFixed(2)}%)` };
  }

  splitBetween.forEach(member => {
    splits[member] = roundCurrency(amount * percentages[member] / 100);
  });

  const totalSplit = Object.values(splits).reduce((a, b) => a + b, 0);
  const diff = roundCurrency(amount - totalSplit);
  if (diff !== 0) {
    splits[splitBetween[0]] = roundCurrency(splits[splitBetween[0]] + diff);
  }

  return { splits, percentages };
}

/**
 * Build and validate equal, percentage, or custom splits for an expense.
 */
export function buildSplits({ amount, splitType = 'equal', splitBetween = [], customSplits = {}, percentageSplits = {} }) {
  const amountNum = Number(amount);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    return { error: 'Please enter a valid amount' };
  }

  if (!Array.isArray(splitBetween) || splitBetween.length === 0) {
    return { error: 'Please select at least one person to split with' };
  }

  const roundedAmount = roundCurrency(amountNum);

  if (splitType === 'equal') {
    const splits = {};
    const perPerson = roundedAmount / splitBetween.length;
    splitBetween.forEach(member => {
      splits[member] = roundCurrency(perPerson);
    });

    const totalSplit = Object.values(splits).reduce((a, b) => a + b, 0);
    const diff = roundCurrency(roundedAmount - totalSplit);
    if (diff !== 0) {
      splits[splitBetween[0]] = roundCurrency(splits[splitBetween[0]] + diff);
    }

    return { splits, splitType: 'equal' };
  }

  if (splitType === 'percentage') {
    const result = calculatePercentageSplits(roundedAmount, splitBetween, (member) => {
      const raw = percentageSplits[member];
      return raw === '' || raw === undefined || raw === null ? 0 : parseFloat(raw);
    });

    if (result.error) {
      return { error: result.error };
    }

    return {
      splits: result.splits,
      splitType: 'percentage',
      percentages: result.percentages
    };
  }

  const splits = {};
  let totalCustom = 0;

  for (const member of splitBetween) {
    const raw = customSplits[member];
    const customAmount = raw === '' || raw === undefined || raw === null ? 0 : parseFloat(raw);
    if (!Number.isFinite(customAmount) || customAmount < 0) {
      return { error: `Invalid custom amount for ${member}` };
    }
    const rounded = roundCurrency(customAmount);
    splits[member] = rounded;
    totalCustom += rounded;
  }

  totalCustom = roundCurrency(totalCustom);
  if (Math.abs(totalCustom - roundedAmount) > 0.01) {
    return {
      error: `Custom splits ($${totalCustom.toFixed(2)}) must equal the total ($${roundedAmount.toFixed(2)})`
    };
  }

  return { splits, splitType: 'custom' };
}

/**
 * Compute live allocation status for custom dollar or percentage split inputs.
 */
export function getSplitAllocationStatus({ amount, splitType, splitBetween = [], customSplits = {}, percentageSplits = {} }) {
  if (splitType === 'percentage') {
    let allocated = 0;
    splitBetween.forEach(member => {
      const val = parseFloat(percentageSplits[member]);
      if (Number.isFinite(val) && val > 0) {
        allocated += val;
      }
    });
    allocated = roundCurrency(allocated);
    const remaining = roundCurrency(100 - allocated);

    if (Math.abs(remaining) <= 0.01) {
      return { status: 'balanced', allocated, remaining: 0, label: '100% allocated ✓' };
    }
    if (remaining > 0) {
      return { status: 'under', allocated, remaining, label: `${remaining.toFixed(remaining % 1 === 0 ? 0 : 2)}% left` };
    }
    const over = Math.abs(remaining);
    return { status: 'over', allocated, remaining, label: `${over.toFixed(over % 1 === 0 ? 0 : 2)}% over 100%` };
  }

  if (splitType === 'custom') {
    const target = roundCurrency(parseFloat(amount) || 0);
    let allocated = 0;
    splitBetween.forEach(member => {
      const val = parseFloat(customSplits[member]);
      if (Number.isFinite(val) && val > 0) {
        allocated += val;
      }
    });
    allocated = roundCurrency(allocated);
    const remaining = roundCurrency(target - allocated);

    if (target <= 0) {
      return { status: 'neutral', allocated, remaining: 0, label: 'Enter total amount' };
    }
    if (Math.abs(remaining) <= 0.01) {
      return { status: 'balanced', allocated, remaining: 0, label: 'Balanced ✓' };
    }
    if (remaining > 0) {
      return { status: 'under', allocated, remaining, label: `$${remaining.toFixed(2)} left` };
    }
    return { status: 'over', allocated, remaining, label: `$${Math.abs(remaining).toFixed(2)} over` };
  }

  return null;
}

/**
 * Determine initial edit modal split mode and field values for an expense.
 * Honors persisted splitType; falls back to equal vs custom for legacy records.
 */
export function getInitialEditSplitState(expense) {
  const splits = expense?.splits && typeof expense.splits === 'object' ? expense.splits : {};
  const amount = Number(expense?.amount) || 0;

  if (expense?.splitType === 'percentage') {
    const percentageSplits = {};
    if (expense.percentages && typeof expense.percentages === 'object') {
      Object.entries(expense.percentages).forEach(([member, pct]) => {
        percentageSplits[member] = String(pct);
      });
    } else if (amount > 0) {
      Object.entries(splits).forEach(([member, amt]) => {
        percentageSplits[member] = ((amt / amount) * 100).toFixed(2);
      });
    }
    return { splitType: 'percentage', customSplits: {}, percentageSplits };
  }

  if (expense?.splitType === 'custom') {
    const customSplits = {};
    Object.entries(splits).forEach(([member, amt]) => {
      customSplits[member] = String(amt);
    });
    return { splitType: 'custom', customSplits, percentageSplits: {} };
  }

  if (expense?.splitType === 'equal') {
    return { splitType: 'equal', customSplits: {}, percentageSplits: {} };
  }

  // Legacy records without persisted splitType: default unequal records to custom.
  if (checkIfEqualSplit(expense)) {
    return { splitType: 'equal', customSplits: {}, percentageSplits: {} };
  }

  const customSplits = {};
  Object.entries(splits).forEach(([member, amt]) => {
    customSplits[member] = String(amt);
  });
  return { splitType: 'custom', customSplits, percentageSplits: {} };
}

/**
 * Check if expense is an equal split.
 */
export function checkIfEqualSplit(expense) {
  const splitValues = Object.values(expense.splits);
  if (splitValues.length === 0) return true;

  const expectedPerPerson = expense.amount / splitValues.length;
  return splitValues.every(val => Math.abs(val - expectedPerPerson) < 0.02);
}

/**
 * Check if expense is a percentage split.
 */
export function checkIfPercentageSplit(expense) {
  if (!expense.splits || Object.keys(expense.splits).length === 0) return false;

  const members = Object.keys(expense.splits);
  let totalPercentage = 0;

  for (const member of members) {
    const splitAmount = expense.splits[member];
    const percentage = (splitAmount / expense.amount) * 100;
    totalPercentage += percentage;
  }

  if (Math.abs(totalPercentage - 100) > 0.01) return false;
  if (checkIfEqualSplit(expense)) return false;

  return true;
}
