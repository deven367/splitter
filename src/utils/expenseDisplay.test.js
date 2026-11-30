import { describe, expect, it } from 'vitest';
import {
  filterExpenses,
  formatExpenseDateBadge,
  fromDateInputValue,
  getExpenseSplitSummary,
  getMemberColorIndex,
  getMemberInitial,
  toDateInputValue
} from './expenseDisplay';

describe('formatExpenseDateBadge', () => {
  it('omits the year when the expense is in the current year', () => {
    const now = new Date(2026, 10, 29);
    const badge = formatExpenseDateBadge(new Date(2026, 10, 29, 12, 0, 0).toISOString(), now);

    expect(badge.month).toBe('Nov');
    expect(badge.day).toBe('29');
    expect(badge.year).toBeNull();
    expect(badge.fullDate).toBeTruthy();
  });

  it('includes a short year suffix for expenses from another year', () => {
    const now = new Date(2026, 10, 29);
    const badge = formatExpenseDateBadge(new Date(2025, 0, 15, 12, 0, 0).toISOString(), now);

    expect(badge.month).toBe('Jan');
    expect(badge.day).toBe('15');
    expect(badge.year).toBe("'25");
  });

  it('handles invalid dates gracefully', () => {
    const badge = formatExpenseDateBadge('not-a-date');
    expect(badge).toEqual({ month: '---', day: '--', year: null, fullDate: '' });
  });
});

describe('member avatar helpers', () => {
  it('extracts uppercase initials and falls back to ?', () => {
    expect(getMemberInitial('deven')).toBe('D');
    expect(getMemberInitial('  Akanksha ')).toBe('A');
    expect(getMemberInitial('')).toBe('?');
    expect(getMemberInitial(null)).toBe('?');
  });

  it('assigns distinct indices based on group order and hashes unknown members deterministically', () => {
    const members = ['Deven', 'Akanksha', 'Rahul'];
    expect(getMemberColorIndex('Deven', members)).toBe(0);
    expect(getMemberColorIndex('Akanksha', members)).toBe(1);
    expect(getMemberColorIndex('Rahul', members)).toBe(2);

    const unknownFirst = getMemberColorIndex('Guest', members);
    const unknownSecond = getMemberColorIndex('Guest', members);
    expect(unknownFirst).toBe(unknownSecond);
    expect(unknownFirst).toBeGreaterThanOrEqual(0);
    expect(unknownFirst).toBeLessThan(6);
  });
});

describe('getExpenseSplitSummary', () => {
  it('summarizes an equal split across all group members as Everyone', () => {
    const expense = {
      id: 1,
      description: 'Final gas',
      amount: 22,
      paidBy: 'Deven',
      splitBetween: ['Deven', 'Akanksha'],
      splits: { Deven: 11, Akanksha: 11 },
      date: '2026-11-29T18:00:00.000Z'
    };

    const summary = getExpenseSplitSummary(expense, ['Deven', 'Akanksha']);

    expect(summary.kind).toBe('equal');
    expect(summary.verb).toBe('paid');
    expect(summary.badgeText).toBe('Everyone · $11.00 ea');
    expect(summary.badgeVariant).toBe('equal');
    expect(summary.expandable).toBe(true);
    expect(summary.breakdown).toEqual([
      { member: 'Deven', amount: 11, percent: 50, isPayer: true, roleLabel: 'share' },
      { member: 'Akanksha', amount: 11, percent: 50, isPayer: false, roleLabel: 'owes' }
    ]);
  });

  it('summarizes equal splits for subsets and when members are omitted', () => {
    const twoOfFour = {
      amount: 30,
      paidBy: 'Deven',
      splitBetween: ['Deven', 'Sam'],
      splits: { Deven: 15, Sam: 15 }
    };
    expect(getExpenseSplitSummary(twoOfFour, ['Deven', 'Sam', 'Alex', 'Priya']).badgeText)
      .toBe('Deven & Sam · $15.00 ea');

    const threeOfFive = {
      amount: 30,
      paidBy: 'Deven',
      splitBetween: ['Deven', 'Sam', 'Alex'],
      splits: { Deven: 10, Sam: 10, Alex: 10 }
    };
    expect(getExpenseSplitSummary(threeOfFive, ['Deven', 'Sam', 'Alex', 'Priya', 'Mia']).badgeText)
      .toBe('3 of 5 · $10.00 ea');

    expect(getExpenseSplitSummary(twoOfFour).badgeText).toBe('2 ways · $15.00 ea');
  });

  it('flags unequal splits as custom with exact breakdown amounts and percentages', () => {
    const expense = {
      id: 2,
      description: 'Dolly Parton Breakfast',
      amount: 25.2,
      paidBy: 'Deven',
      splitBetween: ['Akanksha', 'Deven'],
      splits: { Akanksha: 13.86, Deven: 11.34 }
    };

    const summary = getExpenseSplitSummary(expense, ['Akanksha', 'Deven']);

    expect(summary.kind).toBe('custom');
    expect(summary.verb).toBe('paid');
    expect(summary.badgeText).toBe('Custom · 2 ways');
    expect(summary.badgeVariant).toBe('custom');
    expect(summary.expandable).toBe(true);
    expect(summary.breakdown).toEqual([
      { member: 'Akanksha', amount: 13.86, percent: 55, isPayer: false, roleLabel: 'owes' },
      { member: 'Deven', amount: 11.34, percent: 45, isPayer: true, roleLabel: 'share' }
    ]);
  });

  it('formats a single non-payer recipient as paid for', () => {
    const expense = {
      id: 3,
      description: 'Balance from Splitwise',
      amount: 34.56,
      paidBy: 'Deven',
      splitBetween: ['Rahul'],
      splits: { Rahul: 34.56 }
    };

    const summary = getExpenseSplitSummary(expense, ['Deven', 'Rahul']);

    expect(summary.kind).toBe('direct');
    expect(summary.verb).toBe('paid for');
    expect(summary.badgeText).toBe('Rahul · 100%');
    expect(summary.badgeVariant).toBe('direct');
    expect(summary.expandable).toBe(true);
    expect(summary.breakdown).toEqual([
      { member: 'Rahul', amount: 34.56, percent: 100, isPayer: false, roleLabel: 'owes' }
    ]);
  });

  it('formats a single self-only expense cleanly', () => {
    const expense = {
      amount: 12,
      paidBy: 'Deven',
      splitBetween: ['Deven'],
      splits: { Deven: 12 }
    };

    const summary = getExpenseSplitSummary(expense, ['Deven', 'Rahul']);

    expect(summary.kind).toBe('self');
    expect(summary.verb).toBe('paid for');
    expect(summary.badgeText).toBe('Self only');
  });

  it('keeps payment records non-expandable with a direct target member', () => {
    const payment = {
      id: 4,
      description: 'Payment',
      amount: 571.54,
      paidBy: 'Rahul',
      splitBetween: ['Deven'],
      splits: { Deven: 571.54 },
      type: 'payment'
    };

    const summary = getExpenseSplitSummary(payment, ['Deven', 'Rahul']);

    expect(summary.kind).toBe('payment');
    expect(summary.verb).toBe('paid');
    expect(summary.targetMember).toBe('Deven');
    expect(summary.expandable).toBe(false);
    expect(summary.breakdown).toEqual([]);
  });
});

describe('date input conversion helpers', () => {
  it('converts dates to local YYYY-MM-DD, preserves current timestamp for today, and anchors other dates at local noon', () => {
    const now = new Date(2026, 10, 29, 15, 30, 0);
    expect(toDateInputValue(now)).toBe('2026-11-29');

    // New expense dated today retains exact current timestamp
    expect(fromDateInputValue('2026-11-29', null, now)).toBe(now.toISOString());

    // Past date anchors at local noon and preserves calendar day
    const pastIso = fromDateInputValue('2026-11-08', null, now);
    expect(toDateInputValue(pastIso)).toBe('2026-11-08');

    // Unchanged local date on edit preserves original ISO timestamp
    const originalIso = new Date(2026, 10, 8, 9, 15, 0).toISOString();
    expect(fromDateInputValue('2026-11-08', originalIso, now)).toBe(originalIso);
  });
});

describe('filterExpenses', () => {
  const sample = [
    { id: 1, description: 'Costco Gas', paidBy: 'Deven', splitBetween: ['Deven', 'Akanksha'] },
    { id: 2, description: 'Payment', paidBy: 'Rahul', splitBetween: ['Deven'], type: 'payment' },
    { id: 3, description: 'Kroger Milk', paidBy: 'Rahul', splitBetween: ['Rahul', 'Deven'] }
  ];

  it('filters by description or participant name case-insensitively', () => {
    expect(filterExpenses(sample, { query: 'costco' }).map(e => e.id)).toEqual([1]);
    expect(filterExpenses(sample, { query: 'akanksha' }).map(e => e.id)).toEqual([1]);
    expect(filterExpenses(sample, { query: 'rahul' }).map(e => e.id)).toEqual([2, 3]);
  });

  it('supports hiding payments independently or combined with search', () => {
    expect(filterExpenses(sample, { hidePayments: true }).map(e => e.id)).toEqual([1, 3]);
    expect(filterExpenses(sample, { query: 'rahul', hidePayments: true }).map(e => e.id)).toEqual([3]);
  });
});
