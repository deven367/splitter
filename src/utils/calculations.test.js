import { describe, expect, it } from 'vitest';
import {
  buildSplits,
  calculateBalances,
  calculateSettlements,
  calculateTotalSpending,
  getInitialEditSplitState,
  getSplitAllocationStatus,
  roundCurrency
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
    const total = Object.values(balances).reduce((sum, val) => sum + val, 0);

    expect(Math.abs(total)).toBeLessThan(0.01);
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
    expect(water.splits).toEqual({ Deven: 31.42, Rahul: 31.43 });
    expect(String(water.splits.Deven)).toBe('31.42');

    const threeWay = buildSplits({
      amount: 10,
      splitType: 'equal',
      splitBetween: ['A', 'B', 'C']
    });
    expect(threeWay.splits).toEqual({ A: 3.34, B: 3.33, C: 3.33 });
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
