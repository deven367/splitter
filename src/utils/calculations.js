export function toCents(value) {
  const number = Number(value);
  return Math.sign(number) * Math.round((Math.abs(number) + Number.EPSILON) * 100);
}

export function fromCents(cents) {
  return cents / 100;
}

export function roundCurrency(value) {
  return fromCents(toCents(value));
}

/**
 * Parse a non-negative dollar input without rounding away extra decimal places.
 */
function parseMoneyCents(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;

  const match = /^(\d+)(?:\.(\d{0,2}))?$|^\.(\d{1,2})$/.exec(String(value).trim());
  if (!match) return null;

  const cents = Number(match[1] || 0) * 100 + Number((match[2] ?? match[3] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) && toCents(fromCents(cents)) === cents ? cents : null;
}

export function validateExpenseAmount(amount) {
  const amountCents = parseMoneyCents(amount);
  if (amountCents === null || amountCents < 1) {
    return { error: 'Please enter a valid amount of at least $0.01 with at most two decimal places' };
  }
  return { amountCents };
}

function getSplitInput(values, member) {
  const raw = values && Object.hasOwn(values, member) ? values[member] : undefined;
  return raw == null || raw === '' ? 0 : raw;
}

/**
 * Sum spending across normal expenses, excluding settlement payments.
 */
export function calculateTotalSpending(expenses) {
  return fromCents(expenses.reduce((sumCents, expense) => (
    expense.type === 'payment' ? sumCents : sumCents + (toCents(expense.amount) || 0)
  ), 0));
}

export function calculateBalanceCents(members, expenses) {
  const balances = new Map(members.map(member => [member, 0]));

  for (const { paidBy, splits } of expenses) {
    for (const [member, share] of Object.entries(splits)) {
      if (member === paidBy) continue;
      // Post each stored share as a transfer to its payer. This also keeps
      // legacy expenses with a rounding mismatch balanced in cents.
      const cents = toCents(share);
      balances.set(member, (balances.get(member) ?? 0) - cents);
      balances.set(paidBy, (balances.get(paidBy) ?? 0) + cents);
    }
  }

  return Object.fromEntries(balances);
}

export function calculateBalances(members, expenses) {
  const balanceCents = calculateBalanceCents(members, expenses);
  return Object.fromEntries(Object.entries(balanceCents).map(([member, cents]) => [member, fromCents(cents)]));
}

/**
 * Calculate settlements to minimize transactions.
 */
export function calculateSettlements(members, expenses) {
  const balances = calculateBalanceCents(members, expenses);
  const settlements = [];

  const debtors = [];
  const creditors = [];

  Object.entries(balances).forEach(([member, cents]) => {
    if (cents <= -1) debtors.push({ name: member, cents: -cents });
    else if (cents >= 1) creditors.push({ name: member, cents });
  });

  debtors.sort((a, b) => b.cents - a.cents);
  creditors.sort((a, b) => b.cents - a.cents);

  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const settleCents = Math.min(debtor.cents, creditor.cents);

    settlements.push({
      from: debtor.name,
      to: creditor.name,
      amount: fromCents(settleCents)
    });

    debtor.cents -= settleCents;
    creditor.cents -= settleCents;

    if (debtor.cents === 0) i++;
    if (creditor.cents === 0) j++;
  }

  return settlements;
}

function equalSplits(amountCents, members) {
  const perMember = Math.floor(amountCents / members.length);
  const remainder = amountCents % members.length;
  return Object.fromEntries(members.map((member, index) => [
    member,
    fromCents(perMember + (index < remainder ? 1 : 0))
  ]));
}

function percentageWeights(percentages) {
  // A common integer scale keeps equal fractional remainders tied exactly.
  const decimals = percentages.map(percentage => {
    const [coefficient, exponent = '0'] = String(percentage).split('e');
    const [whole, fraction = ''] = coefficient.split('.');
    return { digits: BigInt(whole + fraction), places: fraction.length - Number(exponent) };
  });
  const places = decimals.reduce((max, decimal) => Math.max(max, decimal.places), 2);
  const weights = decimals.map(decimal => decimal.digits * 10n ** BigInt(places - decimal.places));
  return { weights, hundredth: 10n ** BigInt(places - 2) };
}

function allocatePercentageSplits(amountCents, members, getPercentage) {
  const percentages = members.map(member => getPercentage(member));
  if (percentages.some(percentage => !Number.isFinite(percentage) || percentage < 0)) {
    return { error: 'Percentages must be valid non-negative numbers' };
  }

  const { weights, hundredth } = percentageWeights(percentages);
  const totalWeight = weights.reduce((total, weight) => total + weight, 0n);
  if (totalWeight < 9999n * hundredth || totalWeight > 10001n * hundredth) {
    const totalPercentage = percentages.reduce((sum, percentage) => sum + percentage, 0);
    return { error: `Percentages must sum to 100% (currently ${totalPercentage.toFixed(2)}%)` };
  }

  const shares = weights.map(weight => {
    const numerator = BigInt(amountCents) * weight;
    return { cents: Number(numerator / totalWeight), remainder: numerator % totalWeight };
  });
  const left = amountCents - shares.reduce((sum, share) => sum + share.cents, 0);
  const ranked = shares.filter(share => share.remainder > 0n)
    .sort((a, b) => a.remainder === b.remainder ? 0 : a.remainder > b.remainder ? -1 : 1);
  ranked.slice(0, left).forEach(share => { share.cents++; });

  return {
    splits: Object.fromEntries(members.map((member, index) => [member, fromCents(shares[index].cents)])),
    percentages: Object.fromEntries(members.map((member, index) => [member, percentages[index]]))
  };
}

export function calculatePercentageSplits(amount, splitBetween, getPercentageFn) {
  const { amountCents, error } = validateExpenseAmount(amount);
  if (error) return { error };
  const participantError = validateParticipants(splitBetween);
  if (participantError) return { error: participantError };
  return allocatePercentageSplits(amountCents, splitBetween, getPercentageFn);
}

function validateParticipants(splitBetween) {
  if (!Array.isArray(splitBetween) || splitBetween.length === 0) {
    return 'Please select at least one person to split with';
  }
  if (new Set(splitBetween).size !== splitBetween.length) {
    return 'Please select each person only once';
  }
  return null;
}

function buildCustomSplits(amountCents, splitBetween, customSplits) {
  let totalCents = 0;
  const entries = [];

  for (const member of splitBetween) {
    const cents = parseMoneyCents(getSplitInput(customSplits, member));
    if (cents === null) {
      return { error: `Invalid custom amount for ${member}. Use a non-negative amount with at most two decimal places.` };
    }
    entries.push([member, fromCents(cents)]);
    totalCents += cents;
  }

  if (totalCents !== amountCents) {
    return {
      error: `Custom splits ($${fromCents(totalCents).toFixed(2)}) must equal the total ($${fromCents(amountCents).toFixed(2)})`
    };
  }
  return { splits: Object.fromEntries(entries) };
}

/**
 * Build and validate equal, percentage, or custom splits for an expense.
 */
export function buildSplits({ amount, splitType = 'equal', splitBetween = [], customSplits = {}, percentageSplits = {} }) {
  const { amountCents, error } = validateExpenseAmount(amount);
  if (error) return { error };

  const participantError = validateParticipants(splitBetween);
  if (participantError) return { error: participantError };

  if (splitType === 'equal') {
    return { splits: equalSplits(amountCents, splitBetween), splitType };
  }
  if (splitType === 'percentage') {
    const result = allocatePercentageSplits(amountCents, splitBetween, member => (
      Number(getSplitInput(percentageSplits, member))
    ));
    return result.error ? result : { ...result, splitType };
  }
  const result = buildCustomSplits(amountCents, splitBetween, customSplits);
  return result.error ? result : { ...result, splitType: 'custom' };
}

/**
 * Keep stored shares on edits that do not change the allocation, including
 * expenses saved with earlier equal or percentage rounding rules.
 */
export function buildEditedSplits(expense, draft) {
  const { amountCents, error } = validateExpenseAmount(draft.amount);
  if (error) return { error };

  const initial = getInitialEditSplitState(expense);
  const members = draft.splitBetween;
  const sameAllocation = amountCents === toCents(expense.amount)
    && initial.splitType === draft.splitType
    && members.length === expense.splitBetween.length
    && members.every((member, index) => member === expense.splitBetween[index])
    && members.every(member => (
      String(getSplitInput(initial.customSplits, member)) === String(getSplitInput(draft.customSplits, member))
      && String(getSplitInput(initial.percentageSplits, member)) === String(getSplitInput(draft.percentageSplits, member))
    ));

  if (sameAllocation && !validateParticipants(members) && Object.keys(expense.splits).length === members.length
      && members.every(member => Object.hasOwn(expense.splits, member))) {
    const stored = buildCustomSplits(amountCents, members, expense.splits);
    if (!stored.error) {
      return {
        ...stored,
        splitType: initial.splitType,
        ...(initial.splitType === 'percentage' && expense.percentages ? { percentages: expense.percentages } : {})
      };
    }
  }
  return buildSplits(draft);
}

/**
 * Compute live allocation status for custom dollar or percentage split inputs.
 */
export function getSplitAllocationStatus({ amount, splitType, splitBetween = [], customSplits = {}, percentageSplits = {} }) {
  if (splitType === 'percentage') {
    let allocated = 0;
    splitBetween.forEach(member => {
      const val = Number(getSplitInput(percentageSplits, member));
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
    const allocatedCents = splitBetween.reduce((sum, member) => {
      const cents = parseMoneyCents(getSplitInput(customSplits, member));
      return cents === null ? NaN : sum + cents;
    }, 0);
    if (Number.isNaN(allocatedCents)) {
      return { status: 'neutral', allocated: 0, remaining: 0, label: 'Enter valid cent amounts' };
    }

    const allocated = fromCents(allocatedCents);
    const { amountCents } = validateExpenseAmount(amount);
    if (!amountCents) {
      return { status: 'neutral', allocated, remaining: 0, label: 'Enter total amount' };
    }

    const remaining = fromCents(amountCents - allocatedCents);
    if (remaining === 0) {
      return { status: 'balanced', allocated, remaining, label: 'Balanced ✓' };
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
 */
export function getInitialEditSplitState(expense) {
  const splits = expense?.splits ?? {};
  const amount = Number(expense?.amount) || 0;

  if (expense?.splitType === 'percentage') {
    const entries = expense.percentages
      ? Object.entries(expense.percentages).map(([member, pct]) => [member, String(pct)])
      : Object.entries(splits).map(([member, share]) => [
        member, amount > 0 ? ((share / amount) * 100).toFixed(2) : ''
      ]);
    return { splitType: 'percentage', customSplits: {}, percentageSplits: Object.fromEntries(entries) };
  }

  if (expense?.splitType === 'equal' || (!expense?.splitType && checkIfEqualSplit(expense))) {
    return { splitType: 'equal', customSplits: {}, percentageSplits: {} };
  }

  const customSplits = Object.fromEntries(Object.entries(splits).map(([member, share]) => [member, String(share)]));
  return { splitType: 'custom', customSplits, percentageSplits: {} };
}

export function checkIfEqualSplit(expense) {
  const splits = expense?.splits;
  if (!splits) return false;

  const members = expense.splitBetween ?? Object.keys(splits);
  const { amountCents } = validateExpenseAmount(expense.amount);
  if (!amountCents || validateParticipants(members) || Object.keys(splits).length !== members.length) return false;

  const expected = equalSplits(amountCents, members);
  return members.every(member => (
    Object.hasOwn(splits, member) && parseMoneyCents(splits[member]) === toCents(expected[member])
  ));
}

export function checkIfPercentageSplit(expense) {
  if (!expense.splits || Object.keys(expense.splits).length === 0) return false;
  const totalCents = Object.values(expense.splits).reduce((sum, share) => sum + toCents(share), 0);
  return totalCents === toCents(expense.amount) && !checkIfEqualSplit(expense);
}
