import { describe, expect, it } from 'vitest';
import {
  groupRecordKey,
  isValidBranch,
  isValidRepo,
  legacyGroupKeys,
  mergeSnapshots,
  parseSnapshotJson,
  readGroupRecord,
  removeGroupRecord,
  safeJsonParse,
  snapshotsEqual,
  validateGroups,
  validateSnapshot,
  writeGroupRecord
} from './validation';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    key: (i) => Array.from(map.keys())[i] ?? null,
    get length() { return map.size; },
    _map: map
  };
}

const expense = (overrides = {}) => ({
  id: 1,
  description: 'Dinner',
  amount: 30,
  paidBy: 'Alex',
  splitBetween: ['Alex', 'Sam'],
  splits: { Alex: 15, Sam: 15 },
  splitType: 'equal',
  date: '2026-12-01T12:00:00.000Z',
  ...overrides
});

describe('safeJsonParse', () => {
  it('parses valid JSON and reports invalid JSON without throwing', () => {
    expect(safeJsonParse('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    expect(safeJsonParse('{oops').ok).toBe(false);
    expect(safeJsonParse(undefined).ok).toBe(false);
  });
});

describe('validateGroups', () => {
  it('normalizes, de-duplicates, and keeps default first', () => {
    expect(validateGroups(['Trip', ' Trip ', 'default'])).toEqual({ ok: true, groups: ['default', 'Trip'] });
    expect(validateGroups(['Trip'])).toEqual({ ok: true, groups: ['default', 'Trip'] });
  });

  it('rejects non-arrays, blanks, and unsafe names', () => {
    expect(validateGroups('default').ok).toBe(false);
    expect(validateGroups(['']).ok).toBe(false);
    expect(validateGroups([42]).ok).toBe(false);
    expect(validateGroups(['<script>']).ok).toBe(false);
  });
});

describe('validateSnapshot', () => {
  it('accepts valid expenses and payments, and normalizes missing keys', () => {
    const payment = {
      id: 2, type: 'payment', amount: 10, paidBy: 'Sam', splitBetween: ['Alex'],
      splits: { Alex: 10 }, date: '2026-12-02T00:00:00.000Z'
    };
    const result = validateSnapshot({ members: ['Alex', 'Sam'], expenses: [expense(), payment] });
    expect(result.ok).toBe(true);
    expect(result.snapshot.expenses).toHaveLength(2);
    expect(validateSnapshot({})).toEqual({ ok: true, snapshot: { members: [], expenses: [] } });
  });

  it('accepts legacy records without splitType and custom zero shares', () => {
    const legacy = expense({ splitType: undefined, splits: { Alex: 30, Sam: 0 } });
    delete legacy.splitType;
    expect(validateSnapshot({ members: ['Alex', 'Sam'], expenses: [legacy] }).ok).toBe(true);
  });

  it.each([
    ['non-array members', { members: 'Alex', expenses: [] }],
    ['duplicate members', { members: ['Alex', 'Alex'], expenses: [] }],
    ['non-finite amount', { members: ['Alex', 'Sam'], expenses: [expense({ amount: NaN })] }],
    ['zero amount', { members: ['Alex', 'Sam'], expenses: [expense({ amount: 0, splits: { Alex: 0, Sam: 0 } })] }],
    ['string amount', { members: ['Alex', 'Sam'], expenses: [expense({ amount: '30' })] }],
    ['unknown payer', { members: ['Alex', 'Sam'], expenses: [expense({ paidBy: 'Zed' })] }],
    ['unknown split member', { members: ['Alex'], expenses: [expense({ splitBetween: ['Alex'], splits: { Alex: 15, Sam: 15 } })] }],
    ['split mismatch', { members: ['Alex', 'Sam'], expenses: [expense({ splits: { Alex: 15, Sam: 10 } })] }],
    ['invalid date', { members: ['Alex', 'Sam'], expenses: [expense({ date: 'not a date' })] }],
    ['missing id', { members: ['Alex', 'Sam'], expenses: [expense({ id: null })] }],
    ['duplicate ids', { members: ['Alex', 'Sam'], expenses: [expense(), expense()] }],
    ['payment to self', { members: ['Alex', 'Sam'], expenses: [expense({ type: 'payment', splitBetween: ['Alex'], splits: { Alex: 30 } })] }],
    ['payment to two people', { members: ['Alex', 'Sam'], expenses: [expense({ type: 'payment', paidBy: 'Sam' })] }],
    ['unknown split type', { members: ['Alex', 'Sam'], expenses: [expense({ splitType: 'weird' })] }]
  ])('rejects %s', (_label, value) => {
    const result = validateSnapshot(value);
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('parses + validates JSON text', () => {
    expect(parseSnapshotJson('{"members":[],"expenses":[]}').ok).toBe(true);
    expect(parseSnapshotJson('nope').ok).toBe(false);
  });
});

describe('mergeSnapshots', () => {
  it('unions members and merges expenses by id with local winning', () => {
    const local = {
      members: ['Alex', 'Sam'],
      expenses: [expense({ id: 1, description: 'Local edit' }), expense({ id: 3, date: '2026-12-03T00:00:00.000Z' })]
    };
    const remote = {
      members: ['Alex', 'Kim'],
      expenses: [expense({ id: 1, description: 'Remote' }), expense({ id: 2, paidBy: 'Kim', splitBetween: ['Kim'], splits: { Kim: 30 }, date: '2026-12-02T00:00:00.000Z' })]
    };
    const merged = mergeSnapshots(local, remote);
    expect(merged.members).toEqual(['Alex', 'Sam', 'Kim']);
    expect(merged.expenses.map(e => e.id)).toEqual([3, 2, 1]);
    expect(merged.expenses.find(e => e.id === 1).description).toBe('Local edit');
    expect(validateSnapshot(merged).ok).toBe(true);
  });

  it('compares snapshots structurally', () => {
    expect(snapshotsEqual({ members: ['A'], expenses: [] }, { members: ['A'] })).toBe(true);
    expect(snapshotsEqual({ members: ['A'] }, { members: ['B'] })).toBe(false);
  });
});

describe('group record persistence', () => {
  it('writes one atomic v2 record and reads it back', () => {
    const storage = memoryStorage();
    const record = {
      members: ['Alex', 'Sam'], expenses: [expense()], dirty: true, baseSha: 'abc',
      revision: 4, pendingMessages: ['Add expense'], connectionKey: 'me/data#main'
    };
    expect(writeGroupRecord(storage, 'Trip', record)).toEqual({ ok: true });
    const stored = JSON.parse(storage.getItem(groupRecordKey('Trip')));
    expect(stored.version).toBe(2);
    expect(readGroupRecord(storage, 'Trip').record).toMatchObject({ ...record, version: 2 });
  });

  it('migrates legacy split keys on read and removes them on write', () => {
    const keys = legacyGroupKeys('default');
    const storage = memoryStorage({
      [keys.members]: JSON.stringify(['Alex', 'Sam']),
      [keys.expenses]: JSON.stringify([expense()])
    });
    const { record } = readGroupRecord(storage, 'default');
    expect(record).toMatchObject({ legacy: true, dirty: true, revision: 0, members: ['Alex', 'Sam'] });
    writeGroupRecord(storage, 'default', record);
    expect(storage.getItem(keys.members)).toBeNull();
    expect(storage.getItem(keys.expenses)).toBeNull();
    expect(readGroupRecord(storage, 'default').record.legacy).toBeUndefined();

    const emptyKeys = legacyGroupKeys('Empty');
    const emptyStorage = memoryStorage({
      [emptyKeys.members]: '[]',
      [emptyKeys.expenses]: '[]'
    });
    expect(readGroupRecord(emptyStorage, 'Empty').record).toMatchObject({ legacy: true, dirty: false });
  });

  it('rejects impossible calendar dates like 2026-02-31', () => {
    const res = validateSnapshot({
      members: ['Alex', 'Sam'],
      expenses: [expense({ date: '2026-02-31' })]
    });
    expect(res.ok).toBe(false);
    expect(res.errors[0]).toMatch(/invalid date/);
  });

  it('reports corrupt records instead of silently returning empty data', () => {
    const storage = memoryStorage({ [groupRecordKey('Trip')]: '{broken' });
    const result = readGroupRecord(storage, 'Trip');
    expect(result.record).toBeNull();
    expect(result.error).toMatch(/Corrupt/);

    const invalid = memoryStorage({
      [groupRecordKey('Trip')]: JSON.stringify({ version: 2, members: ['A'], expenses: [expense()] })
    });
    expect(readGroupRecord(invalid, 'Trip').error).toMatch(/Corrupt/);
  });

  it('returns a visible error on quota failures instead of throwing', () => {
    const storage = memoryStorage();
    storage.setItem = () => {
      const error = new Error('quota');
      error.name = 'QuotaExceededError';
      throw error;
    };
    const result = writeGroupRecord(storage, 'Trip', { members: [], expenses: [] });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/storage full/);
  });

  it('handles storage access errors on read and removes all keys on delete', () => {
    const throwing = { getItem: () => { throw new Error('denied'); } };
    expect(readGroupRecord(throwing, 'Trip').error).toMatch(/unavailable/);

    const storage = memoryStorage({ [groupRecordKey('Trip')]: '{}', splitter_Trip_members: '[]' });
    removeGroupRecord(storage, 'Trip');
    expect(storage._map.size).toBe(0);
  });
});

describe('repo/branch validation', () => {
  it('accepts owner/repo and rejects paths or injection', () => {
    expect(isValidRepo('me/splitter-data')).toBe(true);
    expect(isValidRepo('me.org/data_1')).toBe(true);
    expect(isValidRepo('me/data/extra')).toBe(false);
    expect(isValidRepo('../evil')).toBe(false);
    expect(isValidRepo('me/..')).toBe(false);
    expect(isValidRepo('me/data?x=1')).toBe(false);
    expect(isValidBranch('feature/x')).toBe(true);
    expect(isValidBranch('bad branch')).toBe(false);
    expect(isValidBranch('')).toBe(false);
  });
});
