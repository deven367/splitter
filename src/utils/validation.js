// Pure validators/normalizers for persisted Splitter data, plus the versioned
// per-group localStorage record codec. Nothing here touches React.

import { INVALID_GROUP_NAME_CHARS } from './helpers';
import { toDateInputValue } from './expenseDisplay';

export const MONEY_TOLERANCE = 0.011; // $0.01 plus float noise
export const RECORD_VERSION = 2;
export const SPLIT_TYPES = ['equal', 'percentage', 'custom'];
const MAX_PENDING_MESSAGES = 50;

/**
 * JSON.parse that never throws. Returns { ok, value } or { ok: false, error }.
 */
export function safeJsonParse(text) {
  if (typeof text !== 'string') {
    return { ok: false, error: 'Expected JSON text' };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    return { ok: false, error: `Invalid JSON: ${error.message}` };
  }
}

/**
 * Validates a groups list (groups.json / splitter_groups).
 * Normalizes by trimming, de-duplicating and guaranteeing 'default' first.
 */
export function validateGroups(value) {
  if (!Array.isArray(value)) {
    return { ok: false, error: 'Groups must be an array of names' };
  }
  const seen = new Set();
  const groups = [];
  for (const raw of value) {
    if (typeof raw !== 'string' || !raw.trim()) {
      return { ok: false, error: 'Group names must be non-empty strings' };
    }
    const name = raw.trim();
    if (INVALID_GROUP_NAME_CHARS.test(name)) {
      return { ok: false, error: `Invalid group name: ${name.replace(/[<>]/g, '')}` };
    }
    if (seen.has(name)) continue;
    seen.add(name);
    groups.push(name);
  }
  const withoutDefault = groups.filter(g => g !== 'default');
  return { ok: true, groups: ['default', ...withoutDefault] };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidId(id) {
  return (typeof id === 'number' && Number.isFinite(id)) || (typeof id === 'string' && id.length > 0);
}

/**
 * Returns an error string for an invalid expense/payment, or null when valid.
 */
export function validateExpense(expense, memberSet) {
  if (!isPlainObject(expense)) return 'Expense must be an object';
  if (!isValidId(expense.id)) return 'Expense is missing a valid id';
  const label = `Expense ${String(expense.id)}`;

  if (expense.description !== undefined && typeof expense.description !== 'string') {
    return `${label}: description must be text`;
  }
  if (typeof expense.amount !== 'number' || !Number.isFinite(expense.amount) || expense.amount <= 0) {
    return `${label}: amount must be a positive number`;
  }
  if (typeof expense.paidBy !== 'string' || !memberSet.has(expense.paidBy)) {
    return `${label}: payer is not a member`;
  }
  if (!Array.isArray(expense.splitBetween) || expense.splitBetween.length === 0) {
    return `${label}: must be split between at least one member`;
  }
  for (const m of expense.splitBetween) {
    if (typeof m !== 'string' || !memberSet.has(m)) {
      return `${label}: split member is not a member`;
    }
  }
  if (!isPlainObject(expense.splits)) return `${label}: splits must be an object`;

  let total = 0;
  for (const [member, share] of Object.entries(expense.splits)) {
    if (!memberSet.has(member)) return `${label}: split references unknown member`;
    if (typeof share !== 'number' || !Number.isFinite(share) || share < 0) {
      return `${label}: split amounts must be non-negative numbers`;
    }
    total += share;
  }
  if (Math.abs(total - expense.amount) > MONEY_TOLERANCE) {
    return `${label}: splits do not add up to the amount`;
  }
  if (expense.date !== undefined && (typeof expense.date !== 'string' || !toDateInputValue(expense.date))) {
    return `${label}: invalid date`;
  }
  if (expense.splitType !== undefined && !SPLIT_TYPES.includes(expense.splitType)) {
    return `${label}: unknown split type`;
  }
  if (expense.type !== undefined && expense.type !== 'payment') {
    return `${label}: unknown record type`;
  }
  if (expense.type === 'payment') {
    const payee = expense.splitBetween[0];
    if (expense.splitBetween.length !== 1) return `${label}: payment must have exactly one payee`;
    if (payee === expense.paidBy) return `${label}: payment payer and payee must differ`;
    const payeeShare = Object.prototype.hasOwnProperty.call(expense.splits, payee)
      ? expense.splits[payee]
      : NaN;
    if (Math.abs(payeeShare - expense.amount) > MONEY_TOLERANCE) {
      return `${label}: payment split must equal the amount`;
    }
  }
  return null;
}

/**
 * Validates a { members, expenses } snapshot. Missing keys normalize to [];
 * present-but-wrong types are errors. Valid records are returned unchanged.
 */
export function validateSnapshot(value) {
  if (!isPlainObject(value)) {
    return { ok: false, errors: ['Data must be an object with members and expenses'] };
  }
  const members = value.members === undefined ? [] : value.members;
  const expenses = value.expenses === undefined ? [] : value.expenses;
  const errors = [];

  if (!Array.isArray(members)) errors.push('members must be an array');
  if (!Array.isArray(expenses)) errors.push('expenses must be an array');
  if (errors.length) return { ok: false, errors };

  const memberSet = new Set();
  for (const m of members) {
    if (typeof m !== 'string' || !m.trim()) {
      errors.push('Member names must be non-empty strings');
      break;
    }
    if (memberSet.has(m)) {
      errors.push(`Duplicate member: ${m}`);
      break;
    }
    memberSet.add(m);
  }

  const ids = new Set();
  for (const expense of expenses) {
    const error = validateExpense(expense, memberSet);
    if (error) {
      errors.push(error);
      if (errors.length >= 5) break;
      continue;
    }
    const idKey = `${typeof expense.id}:${expense.id}`;
    if (ids.has(idKey)) {
      errors.push(`Duplicate expense id: ${String(expense.id)}`);
      if (errors.length >= 5) break;
    }
    ids.add(idKey);
  }

  if (errors.length) return { ok: false, errors };
  return { ok: true, snapshot: { members: members.slice(), expenses: expenses.slice() } };
}

/**
 * Parse + validate JSON text as a snapshot.
 */
export function parseSnapshotJson(text) {
  const parsed = safeJsonParse(text);
  if (!parsed.ok) return { ok: false, errors: [parsed.error] };
  return validateSnapshot(parsed.value);
}

export function snapshotsEqual(a, b) {
  return JSON.stringify({ m: a?.members || [], e: a?.expenses || [] }) ===
    JSON.stringify({ m: b?.members || [], e: b?.expenses || [] });
}

function expenseTime(expense) {
  const t = Date.parse(expense.date);
  return Number.isNaN(t) ? 0 : t;
}

function expenseIdRank(expense) {
  return typeof expense?.id === 'number' && Number.isFinite(expense.id) ? expense.id : -Infinity;
}

/**
 * Merge two snapshots: union of members (local order first) and union of
 * expenses by id (local version wins on id collisions), newest first.
 * Deletions on one side are NOT propagated (deleted items reappear).
 */
export function mergeSnapshots(local, remote) {
  const members = [...(local?.members || [])];
  for (const m of remote?.members || []) {
    if (!members.includes(m)) members.push(m);
  }

  const byId = new Map();
  const order = [];
  const add = (expense, preferExisting) => {
    const key = `${typeof expense.id}:${expense.id}`;
    if (!byId.has(key)) order.push(key);
    if (!byId.has(key) || !preferExisting) byId.set(key, expense);
  };
  (local?.expenses || []).forEach(e => add(e, false));
  (remote?.expenses || []).forEach(e => add(e, true));

  const expenses = order
    .map((key, index) => ({ expense: byId.get(key), index }))
    .sort((a, b) => (
      (expenseTime(b.expense) - expenseTime(a.expense))
      || (expenseIdRank(b.expense) - expenseIdRank(a.expense))
      || (a.index - b.index)
    ))
    .map(x => x.expense);

  return { members, expenses };
}

// ---------------------------------------------------------------------------
// Versioned per-group localStorage record
// ---------------------------------------------------------------------------

export function groupRecordKey(group) {
  return `splitter_v2_${group}`;
}

export function legacyGroupKeys(group) {
  return { members: `splitter_${group}_members`, expenses: `splitter_${group}_expenses` };
}

/**
 * Normalize a parsed v2 record. Returns { ok, record } or { ok: false, error }.
 */
export function normalizeGroupRecord(value) {
  if (!isPlainObject(value) || value.version !== RECORD_VERSION) {
    return { ok: false, error: 'Unsupported local record version' };
  }
  const result = validateSnapshot({ members: value.members, expenses: value.expenses });
  if (!result.ok) return { ok: false, error: result.errors.join('; ') };

  const revision = Number.isInteger(value.revision) && value.revision >= 0 ? value.revision : 0;
  const pendingMessages = Array.isArray(value.pendingMessages)
    ? value.pendingMessages.filter(m => typeof m === 'string').slice(-MAX_PENDING_MESSAGES)
    : [];

  return {
    ok: true,
    record: {
      version: RECORD_VERSION,
      members: result.snapshot.members,
      expenses: result.snapshot.expenses,
      dirty: value.dirty === true,
      baseSha: typeof value.baseSha === 'string' && value.baseSha ? value.baseSha : null,
      revision,
      pendingMessages,
      connectionKey: typeof value.connectionKey === 'string' ? value.connectionKey : null
    }
  };
}

/**
 * Read a group's record from storage, migrating legacy split keys on the fly.
 * Never throws: returns { record: null } when absent, { record: null, error }
 * when present but corrupt/unreadable, and record.legacy = true when migrated.
 */
export function readGroupRecord(storage, group) {
  let raw;
  try {
    raw = storage.getItem(groupRecordKey(group));
  } catch (error) {
    return { record: null, error: `Local storage unavailable: ${error.message}` };
  }

  if (raw !== null && raw !== undefined) {
    const parsed = safeJsonParse(raw);
    if (!parsed.ok) return { record: null, error: `Corrupt local data for group: ${parsed.error}` };
    const normalized = normalizeGroupRecord(parsed.value);
    if (!normalized.ok) return { record: null, error: `Corrupt local data for group: ${normalized.error}` };
    return { record: normalized.record };
  }

  const keys = legacyGroupKeys(group);
  let rawMembers;
  let rawExpenses;
  try {
    rawMembers = storage.getItem(keys.members);
    rawExpenses = storage.getItem(keys.expenses);
  } catch (error) {
    return { record: null, error: `Local storage unavailable: ${error.message}` };
  }
  if (rawMembers == null && rawExpenses == null) return { record: null };

  const members = rawMembers == null ? { ok: true, value: [] } : safeJsonParse(rawMembers);
  const expenses = rawExpenses == null ? { ok: true, value: [] } : safeJsonParse(rawExpenses);
  if (!members.ok || !expenses.ok) {
    return { record: null, error: 'Corrupt legacy local data for group' };
  }
  const result = validateSnapshot({ members: members.value, expenses: expenses.value });
  if (!result.ok) {
    return { record: null, error: `Corrupt legacy local data for group: ${result.errors.join('; ')}` };
  }
  const hasLegacyData = result.snapshot.members.length > 0 || result.snapshot.expenses.length > 0;
  return {
    record: {
      version: RECORD_VERSION,
      members: result.snapshot.members,
      expenses: result.snapshot.expenses,
      dirty: hasLegacyData,
      baseSha: null,
      revision: 0,
      pendingMessages: hasLegacyData ? ['Upload local changes'] : [],
      connectionKey: null,
      legacy: true
    }
  };
}

/**
 * Atomically write a group's record (single key) and drop legacy keys.
 * Returns { ok: true } or { ok: false, error } (quota/access errors).
 */
export function writeGroupRecord(storage, group, record) {
  const payload = {
    version: RECORD_VERSION,
    members: record.members,
    expenses: record.expenses,
    dirty: record.dirty === true,
    baseSha: record.baseSha || null,
    revision: Number.isInteger(record.revision) ? record.revision : 0,
    pendingMessages: (record.pendingMessages || []).slice(-MAX_PENDING_MESSAGES),
    connectionKey: record.connectionKey ?? null
  };
  try {
    storage.setItem(groupRecordKey(group), JSON.stringify(payload));
  } catch (error) {
    return { ok: false, error: `Could not save to this device (${error.name === 'QuotaExceededError' ? 'storage full' : error.message})` };
  }
  try {
    const keys = legacyGroupKeys(group);
    storage.removeItem(keys.members);
    storage.removeItem(keys.expenses);
  } catch {
    // Legacy cleanup is best-effort; the v2 record takes precedence.
  }
  return { ok: true };
}

export function removeGroupRecord(storage, group) {
  try {
    const keys = legacyGroupKeys(group);
    storage.removeItem(groupRecordKey(group));
    storage.removeItem(keys.members);
    storage.removeItem(keys.expenses);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

/**
 * Validate a GitHub "owner/repo" string.
 */
export function isValidRepo(repo) {
  return typeof repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(repo) && !repo.split('/').some(p => p === '.' || p === '..');
}

export function isValidBranch(branch) {
  return typeof branch === 'string' && branch.length > 0 && branch.length <= 255 && !/\s/.test(branch) && !branch.includes('..');
}
