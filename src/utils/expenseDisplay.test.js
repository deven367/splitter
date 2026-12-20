import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  filterExpenses,
  formatDateForExport,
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

  it('displays a near-equal legacy split as custom with its original shares', () => {
    const expense = { amount: 1, paidBy: 'A', splitBetween: ['A', 'B'], splits: { A: 0.49, B: 0.51 } };
    const summary = getExpenseSplitSummary(expense);
    expect(summary.kind).toBe('custom');
    expect(summary.breakdown.map(entry => entry.amount)).toEqual([0.49, 0.51]);
  });

  it('shows the actual range of cent shares on an equal split with a remainder', () => {
    const expense = {
      amount: 0.03, paidBy: 'A', splitBetween: ['A', 'B', 'C', 'D', 'E', 'F'],
      splits: { A: 0.01, B: 0.01, C: 0.01, D: 0, E: 0, F: 0 }
    };
    expect(getExpenseSplitSummary(expense).badgeText).toBe('6 ways · $0.00–$0.01');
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

describe('calendar date helpers', () => {
  it('uses the local day for legacy ISO dates and persists the selected calendar date on edit', () => {
    const now = new Date(2026, 10, 29, 15, 30, 0);
    const original = new Date(2026, 10, 8, 9, 15, 0);
    expect(toDateInputValue(now)).toBe('2026-11-29');
    expect(toDateInputValue(original.toISOString())).toBe('2026-11-08');
    expect(formatDateForExport(original.toISOString())).toBe(original.toLocaleDateString());
    expect(fromDateInputValue('2026-11-29', null, now)).toBe('2026-11-29');
    expect(fromDateInputValue('2026-11-08', original.toISOString(), now)).toBe('2026-11-08');
    expect(fromDateInputValue('', original.toISOString(), now)).toBe('2026-11-08');
    expect(fromDateInputValue('', null, now)).toBe('2026-11-29');
  });

  it('rejects impossible days and accepts a leap day', () => {
    for (const invalid of ['2026-02-29', '2026-02-30', '2026-13-01', 'not-a-date']) {
      expect(toDateInputValue(invalid)).toBe('');
      expect(formatDateForExport(invalid)).toBe('');
      expect(formatExpenseDateBadge(invalid).day).toBe('--');
    }
    expect(toDateInputValue('2028-02-29')).toBe('2028-02-29');
  });

  it.each([
    ['America/Los_Angeles', '2026-01-01'],
    ['America/Indiana/Indianapolis', '2026-01-01'],
    ['Pacific/Kiritimati', '2026-01-02'],
    ['Pacific/Apia', '2026-01-02']
  ])('preserves chosen dates across DST and year boundaries in %s', (timeZone, legacyDay) => {
    const moduleUrl = new URL('./expenseDisplay.js', import.meta.url).href;
    const script = `
      import assert from 'node:assert/strict';
      import { toDateInputValue, fromDateInputValue, formatExpenseDateBadge, formatDateForExport }
        from ${JSON.stringify(moduleUrl)};

      const dates = [
        ['2026-12-31', 'Dec', '31', "'26"],
        ['2027-01-01', 'Jan', '1', null],
        ['2026-03-08', 'Mar', '8', "'26"],
        ['2026-11-01', 'Nov', '1', "'26"],
        ['2011-12-30', 'Dec', '30', "'11"]
      ];
      const now = new Date(2027, 0, 2, 12);
      for (const [value, month, day, year] of dates) {
        const [yyyy, mm, dd] = value.split('-').map(Number);
        const expectedLabel = new Date(Date.UTC(yyyy, mm - 1, dd))
          .toLocaleDateString(undefined, { timeZone: 'UTC' });
        assert.equal(toDateInputValue(value), value);
        assert.equal(fromDateInputValue(value, null, now), value);
        assert.equal(formatDateForExport(value), expectedLabel);
        assert.deepEqual(formatExpenseDateBadge(value, now), { month, day, year, fullDate: expectedLabel });
      }

      const legacy = '2026-01-01T17:00:00.000Z';
      assert.equal(toDateInputValue(legacy), ${JSON.stringify(legacyDay)});
      assert.equal(formatDateForExport(legacy), new Date(legacy).toLocaleDateString());
    `;
    execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, TZ: timeZone }, stdio: 'pipe'
    });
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
