import { describe, expect, it } from 'vitest';
import {
  buildEditedSplits,
  buildSplits,
  calculateBalanceCents,
  calculateBalances,
  calculateSettlements,
  calculateTotalSpending,
  getInitialEditSplitState,
  getSplitAllocationStatus,
  roundCurrency,
  toCents,
  validateExpenseAmount
} from './calculations';

describe('roundCurrency and calculateTotalSpending', () => {
  it('eliminates binary floating-point drift on cents', () => {
    expect(roundCurrency(31.43 - 0.01)).toBe(31.42);
    expect(roundCurrency(0.1 + 0.2)).toBe(0.3);
  });

  it('excludes settlement payments from spending totals', () => {
    const expenses = [
      { id: 1, amount: 62.85, paidBy: 'Deven', splitBetween: ['Deven', 'Rahul'], splits: { Deven: 31.42, Rahul: 31.43 } },
      { id: 2, amount: 571.54, paidBy: 'Rahul', splitBetween: ['Deven'], splits: { Deven: 571.54 }, type: 'payment' },
      { id: 3, amount: 22.00, paidBy: 'Deven', splitBetween: ['Deven', 'Rahul'], splits: { Deven: 11, Rahul: 11 } }
    ];

    expect(calculateTotalSpending(expenses)).toBe(84.85);
  });
});

describe('calculateBalances and calculateSettlements', () => {
  it('maintains zero-sum balances across normal expenses and payments', () => {
    const members = ['Deven', 'Akanksha', 'Rahul'];
    const expenses = [
      {
        amount: 60,
        paidBy: 'Deven',
        splitBetween: ['Deven', 'Akanksha', 'Rahul'],
        splits: { Deven: 20, Akanksha: 20, Rahul: 20 }
      },
      {
        amount: 20,
        paidBy: 'Rahul',
        splitBetween: ['Deven'],
        splits: { Deven: 20 },
        type: 'payment'
      }
    ];

    const balances = calculateBalances(members, expenses);
    const totalCents = Object.values(balances).reduce((sum, val) => sum + toCents(val), 0);

    expect(totalCents).toBe(0);
    expect(balances.Deven).toBe(20);
    expect(balances.Akanksha).toBe(-20);
    expect(balances.Rahul).toBe(0);

    expect(calculateSettlements(members, expenses)).toEqual([
      { from: 'Akanksha', to: 'Deven', amount: 20 }
    ]);
  });
});

describe('buildSplits', () => {
  it('computes equal splits with penny remainder rounded cleanly to two decimals', () => {
    const water = buildSplits({
      amount: 62.85,
      splitType: 'equal',
      splitBetween: ['Deven', 'Rahul']
    });

    expect(water.error).toBeUndefined();
    expect(water.splitType).toBe('equal');
    expect(water.splits).toEqual({ Deven: 31.43, Rahul: 31.42 });

    const threeWay = buildSplits({
      amount: 10,
      splitType: 'equal',
      splitBetween: ['A', 'B', 'C']
    });
    expect(threeWay.splits).toEqual({ A: 3.34, B: 3.33, C: 3.33 });
  });

  it('distributes a tiny equal amount as one cent per member until exhausted', () => {
    const splitBetween = ['F', 'E', 'D', 'C', 'B', 'A'];
    const { splits } = buildSplits({ amount: '0.03', splitBetween });
    expect(splits).toEqual({ F: 0.01, E: 0.01, D: 0.01, C: 0, B: 0, A: 0 });
  });

  it.each([0, -1, NaN, Infinity, 0.004, '0.004', 10.005, '10.005', '10.000', '2abc', '', null])(
    'rejects an invalid expense or payment amount (%s)',
    amount => {
      expect(validateExpenseAmount(amount).error).toContain('at most two decimal places');
      for (const splitType of ['equal', 'percentage', 'custom']) {
        expect(buildSplits({ amount, splitType, splitBetween: ['A'] }).error)
          .toContain('at most two decimal places');
      }
    }
  );

  it.each([['.01', 1], ['42.50', 4250], [0.29, 29], ['1.', 100]])(
    'accepts %s as %s cents',
    (amount, cents) => expect(validateExpenseAmount(amount)).toEqual({ amountCents: cents })
  );

  it('rejects duplicate participants before allocating money', () => {
    expect(buildSplits({ amount: 1, splitBetween: ['A', 'A'] }).error).toContain('only once');
  });

  it('validates and computes percentage splits while persisting percentages', () => {
    const valid = buildSplits({
      amount: 25.2,
      splitType: 'percentage',
      splitBetween: ['Akanksha', 'Deven'],
      percentageSplits: { Akanksha: '55', Deven: '45' }
    });

    expect(valid.error).toBeUndefined();
    expect(valid.splitType).toBe('percentage');
    expect(valid.splits).toEqual({ Akanksha: 13.86, Deven: 11.34 });
    expect(valid.percentages).toEqual({ Akanksha: 55, Deven: 45 });

    const invalidSum = buildSplits({
      amount: 25.2,
      splitType: 'percentage',
      splitBetween: ['Akanksha', 'Deven'],
      percentageSplits: { Akanksha: '60', Deven: '30' }
    });
    expect(invalidSum.error).toContain('100%');

    const negative = buildSplits({
      amount: 25.2,
      splitType: 'percentage',
      splitBetween: ['Akanksha', 'Deven'],
      percentageSplits: { Akanksha: '-10', Deven: '110' }
    });
    expect(negative.error).toBeTruthy();
  });

  it('awards a tied percentage remainder to the first positive participant', () => {
    const { splits } = buildSplits({
      amount: '0.01',
      splitType: 'percentage',
      splitBetween: ['A', 'C', 'B'],
      percentageSplits: { A: 0, C: 50, B: 50 }
    });
    expect(splits).toEqual({ A: 0, C: 0.01, B: 0 });
  });

  it.each([
    ['0.05', { A: 33, B: 33, C: 34 }, { A: 0.02, B: 0.01, C: 0.02 }],
    ['0.01', { A: 20, B: 30, C: 50 }, { A: 0, B: 0, C: 0.01 }],
    ['500', { A: 33.33, B: 33.33, C: 33.33 }, { A: 166.67, B: 166.67, C: 166.66 }],
    ['0.50', { A: 49.99, B: 49.99, C: 0.03 }, { A: 0.25, B: 0.25, C: 0 }]
  ])('allocates $%s by largest remainder without losing cents', (amount, percentageSplits, expected) => {
    const result = buildSplits({
      amount, splitType: 'percentage', splitBetween: ['A', 'B', 'C'], percentageSplits
    });
    expect(result.splits).toEqual(expected);
    expect(Object.values(result.splits).reduce((sum, share) => sum + toCents(share), 0)).toBe(toCents(amount));
  });

  it.each([0.99, 1.01])('rejects a custom allocation off by exactly one cent ($%s)', share => {
    const draft = { amount: 1, splitType: 'custom', splitBetween: ['A'], customSplits: { A: share } };
    expect(buildSplits(draft).error).toContain('must equal the total');
    expect(getSplitAllocationStatus(draft).remaining).toBe(share < 1 ? 0.01 : -0.01);
  });

  it.each([-0.01, NaN, Infinity, 0.004, '10.005', '2abc', '0.000'])(
    'rejects a custom share with invalid cent precision or value (%s)',
    share => {
      const draft = { amount: 1, splitType: 'custom', splitBetween: ['A', 'B'], customSplits: { A: share, B: 1 } };
      expect(buildSplits(draft).error).toContain('Invalid custom amount for A');
      expect(getSplitAllocationStatus(draft).status).toBe('neutral');
    }
  );

  it('validates custom dollar splits and rejects mismatches or negatives', () => {
    const valid = buildSplits({
      amount: 25.2,
      splitType: 'custom',
      splitBetween: ['Akanksha', 'Deven'],
      customSplits: { Akanksha: '15.20', Deven: '10.00' }
    });
    expect(valid.error).toBeUndefined();
    expect(valid.splitType).toBe('custom');
    expect(valid.splits).toEqual({ Akanksha: 15.2, Deven: 10 });

    const mismatch = buildSplits({
      amount: 25.2,
      splitType: 'custom',
      splitBetween: ['Akanksha', 'Deven'],
      customSplits: { Akanksha: '10', Deven: '10' }
    });
    expect(mismatch.error).toContain('must equal the total');

    const empty = buildSplits({
      amount: 25.2,
      splitType: 'equal',
      splitBetween: []
    });
    expect(empty.error).toBeTruthy();
  });
});

describe('getInitialEditSplitState', () => {
  it('restores persisted equal, custom, and percentage split modes faithfully', () => {
    expect(getInitialEditSplitState({
      amount: 22,
      splitType: 'equal',
      splits: { Deven: 11, Akanksha: 11 }
    })).toEqual({
      splitType: 'equal',
      customSplits: {},
      percentageSplits: {}
    });

    expect(getInitialEditSplitState({
      amount: 25.2,
      splitType: 'custom',
      splits: { Akanksha: 13.86, Deven: 11.34 }
    })).toEqual({
      splitType: 'custom',
      customSplits: { Akanksha: '13.86', Deven: '11.34' },
      percentageSplits: {}
    });

    expect(getInitialEditSplitState({
      amount: 25.2,
      splitType: 'percentage',
      percentages: { Akanksha: 55, Deven: 45 },
      splits: { Akanksha: 13.86, Deven: 11.34 }
    })).toEqual({
      splitType: 'percentage',
      customSplits: {},
      percentageSplits: { Akanksha: '55', Deven: '45' }
    });
  });

  it('defaults legacy unequal records without splitType to custom rather than guessing percentage', () => {
    const legacyUnequal = {
      amount: 25.2,
      splits: { Akanksha: 13.86, Deven: 11.34 }
    };
    expect(getInitialEditSplitState(legacyUnequal)).toEqual({
      splitType: 'custom',
      customSplits: { Akanksha: '13.86', Deven: '11.34' },
      percentageSplits: {}
    });

    const legacyEqual = {
      amount: 22,
      splits: { Akanksha: 11, Deven: 11 }
    };
    expect(getInitialEditSplitState(legacyEqual).splitType).toBe('equal');
  });
});

describe('getSplitAllocationStatus', () => {
  it('tracks remaining, balanced, and over-allocated states for custom dollar splits', () => {
    expect(getSplitAllocationStatus({
      amount: '25.20',
      splitType: 'custom',
      splitBetween: ['Akanksha', 'Deven'],
      customSplits: { Akanksha: '13.86', Deven: '11.34' }
    })).toMatchObject({ status: 'balanced', label: 'Balanced ✓' });

    expect(getSplitAllocationStatus({
      amount: '25.20',
      splitType: 'custom',
      splitBetween: ['Akanksha', 'Deven'],
      customSplits: { Akanksha: '15.00', Deven: '6.00' }
    })).toMatchObject({ status: 'under', remaining: 4.2, label: '$4.20 left' });

    expect(getSplitAllocationStatus({
      amount: '25.20',
      splitType: 'custom',
      splitBetween: ['Akanksha', 'Deven'],
      customSplits: { Akanksha: '20.00', Deven: '10.00' }
    })).toMatchObject({ status: 'over', label: '$4.80 over' });
  });

  it('tracks remaining, balanced, and over-allocated states for percentage splits', () => {
    expect(getSplitAllocationStatus({
      amount: '25.20',
      splitType: 'percentage',
      splitBetween: ['Akanksha', 'Deven'],
      percentageSplits: { Akanksha: '55', Deven: '45' }
    })).toMatchObject({ status: 'balanced', label: '100% allocated ✓' });

    expect(getSplitAllocationStatus({
      amount: '25.20',
      splitType: 'percentage',
      splitBetween: ['Akanksha', 'Deven'],
      percentageSplits: { Akanksha: '55', Deven: '30' }
    })).toMatchObject({ status: 'under', remaining: 15, label: '15% left' });

    expect(getSplitAllocationStatus({
      amount: '25.20',
      splitType: 'percentage',
      splitBetween: ['Akanksha', 'Deven'],
      percentageSplits: { Akanksha: '60', Deven: '50' }
    })).toMatchObject({ status: 'over', label: '10% over 100%' });
  });

  it('returns null for equal splits', () => {
    expect(getSplitAllocationStatus({ amount: '20', splitType: 'equal', splitBetween: ['A', 'B'] })).toBeNull();
  });
});

describe('safe member keys', () => {
  const splitBetween = ['__proto__', 'constructor', 'prototype', 'toString'];

  it.each(['equal', 'custom', 'percentage'])('round-trips %s splits and edit fields through JSON', splitType => {
    const customSplits = JSON.parse('{"__proto__": "0.01", "constructor": "0.01", "prototype": "0.01", "toString": "0.01"}');
    const percentageSplits = JSON.parse('{"__proto__": "25", "constructor": "25", "prototype": "25", "toString": "25"}');
    const result = buildSplits({ amount: 0.04, splitType, splitBetween, customSplits, percentageSplits });
    const stored = JSON.parse(JSON.stringify({ ...result, amount: 0.04, splitBetween }));
    expect(Object.keys(stored.splits)).toEqual(splitBetween);
    expect(Object.values(stored.splits)).toEqual([0.01, 0.01, 0.01, 0.01]);
    expect(Object.getPrototypeOf(result.splits)).toBe(Object.prototype);
    const initial = getInitialEditSplitState(stored);
    expect(initial.splitType).toBe(splitType);
    if (splitType === 'custom') expect(initial.customSplits).toEqual(customSplits);
    if (splitType === 'percentage') expect(initial.percentageSplits).toEqual(percentageSplits);
    expect(buildEditedSplits(stored, { ...initial, amount: 0.04, splitBetween }).splits).toEqual(result.splits);
  });

  it('treats inherited custom and percentage fields as missing', () => {
    const draft = { amount: 0.02, splitBetween: ['__proto__', 'constructor', 'Alex'] };
    const custom = buildSplits({ ...draft, splitType: 'custom', customSplits: { Alex: '0.02' } });
    const percentage = buildSplits({ ...draft, splitType: 'percentage', percentageSplits: { Alex: '100' } });
    for (const { splits } of [custom, percentage]) {
      expect(splits.__proto__).toBe(0);
      expect(splits.constructor).toBe(0);
      expect(splits.Alex).toBe(0.02);
    }
  });

  it('accumulates exact cents for legacy payers and participants with prototype names', () => {
    const expenses = [
      { paidBy: '__proto__', amount: 0.03, splits: JSON.parse('{"__proto__": 0.01, "constructor": 0.01, "toString": 0.01}') },
      { paidBy: 'toString', amount: 0.01, splits: JSON.parse('{"__proto__": 0.01}'), type: 'payment' }
    ];
    const balances = calculateBalanceCents(splitBetween, expenses);
    expect(Object.entries(balances)).toEqual([
      ['__proto__', 1], ['constructor', -1], ['prototype', 0], ['toString', 0]
    ]);
    expect(calculateBalances(splitBetween, expenses).__proto__).toBe(0.01);
    expect(calculateSettlements(splitBetween, expenses)).toEqual([
      { from: 'constructor', to: '__proto__', amount: 0.01 }
    ]);
  });
});

describe('cent settlement parity', () => {
  const members = ['A', 'B'];
  const expense = amount => ({ paidBy: 'A', amount, splits: { B: amount } });
  const payment = { paidBy: 'B', amount: 0.19, splits: { A: 0.19 }, type: 'payment' };

  it.each([[[expense(0.01)]], [[expense(0.2), payment]]])('settles one cent regardless of how it accrued', expenses => {
    expect(calculateBalanceCents(members, expenses)).toEqual({ A: 1, B: -1 });
    expect(calculateBalances(members, expenses)).toEqual({ A: 0.01, B: -0.01 });
    expect(calculateSettlements(members, expenses)).toEqual([{ from: 'B', to: 'A', amount: 0.01 }]);
  });

  it('keeps legacy one-cent mismatches zero-sum using the stored shares', () => {
    const oldExpense = { paidBy: 'A', amount: 1, splits: { A: 0.5, B: 0.49 } };
    expect(calculateBalanceCents(members, [oldExpense])).toEqual({ A: 49, B: -49 });
  });

  it('clears every balance when the suggested settlements are posted as payments', () => {
    const all = ['A', 'B', 'C', 'D', 'E', 'F'];
    const expenses = [0.03, 0.11, 0.19, 0.20, 10.01].flatMap(amount => (
      all.map((paidBy, index) => ({
        ...buildSplits({ amount, splitBetween: all.slice(index) }),
        amount,
        paidBy
      }))
    ));

    expect(Object.values(calculateBalanceCents(all, expenses)).reduce((sum, cents) => sum + cents, 0)).toBe(0);
    const payments = calculateSettlements(all, expenses).map(({ from, to, amount }) => ({
      paidBy: from, amount, splits: { [to]: amount }, type: 'payment'
    }));
    expect(Object.values(calculateBalanceCents(all, [...expenses, ...payments]))).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe('buildEditedSplits', () => {
  it.each([
    [undefined, 1, { A: 0.49, B: 0.51 }, 'custom'],
    [undefined, 1.01, { A: 0.51, B: 0.50 }, 'equal'],
    [undefined, 1.01, { A: 0.50, B: 0.51 }, 'custom'],
    ['equal', 1.01, { A: 0.50, B: 0.51 }, 'equal'],
    ['percentage', 1.01, { A: 0.50, B: 0.51 }, 'percentage']
  ])('preserves stored shares on a description-only edit (%s, $%s)', (splitType, amount, splits, expectedMode) => {
    const splitBetween = ['A', 'B'];
    const expense = { splitType, amount, splits, splitBetween };
    if (splitType === 'percentage') expense.percentages = { A: 50, B: 50 };

    const initial = getInitialEditSplitState(expense);
    expect(initial.splitType).toBe(expectedMode);
    const result = buildEditedSplits(expense, { ...initial, amount, splitBetween });
    expect(result.splits).toEqual(splits);
    expect(result.percentages).toEqual(expense.percentages);
  });

  it('recomputes the allocation when its inputs change', () => {
    const expense = { amount: 1.01, splitType: 'equal', splits: { A: 0.50, B: 0.51 }, splitBetween: ['A', 'B'] };
    const draft = { ...getInitialEditSplitState(expense), amount: 1.03, splitBetween: expense.splitBetween };
    expect(buildEditedSplits(expense, draft).splits).toEqual({ A: 0.52, B: 0.51 });
  });

  it('validates sub-cent fields even if their numeric value matches a stored share', () => {
    const expense = { amount: 1, splitType: 'custom', splits: { A: 1, B: 0 }, splitBetween: ['A', 'B'] };
    const draft = {
      ...getInitialEditSplitState(expense),
      amount: expense.amount,
      splitBetween: expense.splitBetween,
      customSplits: { A: '1', B: '0.000' }
    };
    expect(buildEditedSplits(expense, draft).error).toContain('Invalid custom amount for B');
  });
});
