import { checkIfEqualSplit } from './calculations';

export const MEMBER_AVATAR_COLORS = 6;

/**
 * Format a Date or ISO string into a local YYYY-MM-DD string for <input type="date">.
 */
export function toDateInputValue(dateValue = new Date()) {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '';

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Convert a YYYY-MM-DD input value into an ISO string.
 * - Preserves fallbackIso when the local calendar date is unchanged.
 * - Uses the current timestamp for new expenses dated today so same-day
 *   entries retain distinct chronological order.
 * - Anchors other dates at local noon so timezone offsets don't shift the day.
 */
export function fromDateInputValue(dateStr, fallbackIso = null, now = new Date()) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return fallbackIso || now.toISOString();
  }

  if (fallbackIso && toDateInputValue(fallbackIso) === dateStr) {
    return fallbackIso;
  }

  if (!fallbackIso && dateStr === toDateInputValue(now)) {
    return now.toISOString();
  }

  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day, 12, 0, 0).toISOString();
}

/**
 * Filter expenses by text query (description or participant names) and payment visibility.
 */
export function filterExpenses(expenses, { query = '', hidePayments = false } = {}) {
  const normalized = String(query || '').trim().toLowerCase();

  return expenses.filter(expense => {
    if (hidePayments && expense.type === 'payment') {
      return false;
    }

    if (!normalized) {
      return true;
    }

    const haystack = [
      expense.type === 'payment' ? 'payment' : '',
      expense.description || '',
      expense.paidBy || '',
      ...(Array.isArray(expense.splitBetween) ? expense.splitBetween : [])
    ].join(' ').toLowerCase();

    return haystack.includes(normalized);
  });
}

/**
 * Format an ISO or parseable date string into compact calendar badge parts.
 */
export function formatExpenseDateBadge(dateValue, now = new Date()) {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) {
    return { month: '---', day: '--', year: null, fullDate: '' };
  }

  const month = date.toLocaleDateString('en-US', { month: 'short' });
  const day = String(date.getDate());
  const fullYear = date.getFullYear();
  const year = fullYear !== now.getFullYear() ? `'${String(fullYear).slice(-2)}` : null;

  return {
    month,
    day,
    year,
    fullDate: date.toLocaleDateString()
  };
}

/**
 * Return the uppercase initial for a member avatar badge.
 */
export function getMemberInitial(name) {
  const trimmed = String(name || '').trim();
  return trimmed ? trimmed[0].toUpperCase() : '?';
}

/**
 * Deterministic palette index for a member. Uses the member's position in the
 * group list when available so small groups get distinct colors without collisions.
 */
export function getMemberColorIndex(name, members = [], paletteSize = MEMBER_AVATAR_COLORS) {
  if (!name || paletteSize <= 0) return 0;

  const index = members.indexOf(name);
  if (index !== -1) {
    return index % paletteSize;
  }

  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return hash % paletteSize;
}

/**
 * Build a concise, structured summary and per-member breakdown for an expense row.
 */
export function getExpenseSplitSummary(expense, members = []) {
  const splitBetween = Array.isArray(expense?.splitBetween) ? expense.splitBetween : [];
  const splits = expense?.splits && typeof expense.splits === 'object' ? expense.splits : {};
  const amount = Number(expense?.amount) || 0;
  const paidBy = expense?.paidBy || '';
  const isPayment = expense?.type === 'payment';

  if (isPayment) {
    return {
      kind: 'payment',
      verb: 'paid',
      targetMember: splitBetween[0] || '',
      badgeText: '',
      badgeVariant: 'payment',
      expandable: false,
      breakdown: []
    };
  }

  const orderedMembers = [...splitBetween];
  Object.keys(splits).forEach(member => {
    if (!orderedMembers.includes(member)) {
      orderedMembers.push(member);
    }
  });

  const breakdown = orderedMembers.map(member => {
    const shareAmount = Number(splits[member]) || 0;
    const percent = amount > 0 ? Math.round((shareAmount / amount) * 100) : 0;
    const isPayer = member === paidBy;

    return {
      member,
      amount: shareAmount,
      percent,
      isPayer,
      roleLabel: isPayer ? 'share' : 'owes'
    };
  });

  if (splitBetween.length === 0) {
    return {
      kind: 'unknown',
      verb: 'paid',
      targetMember: '',
      badgeText: '',
      badgeVariant: 'equal',
      expandable: false,
      breakdown
    };
  }

  if (splitBetween.length === 1) {
    const onlyMember = splitBetween[0];
    if (onlyMember === paidBy) {
      return {
        kind: 'self',
        verb: 'paid for',
        targetMember: onlyMember,
        badgeText: 'Self only',
        badgeVariant: 'equal',
        expandable: true,
        breakdown
      };
    }

    return {
      kind: 'direct',
      verb: 'paid for',
      targetMember: onlyMember,
      badgeText: `${onlyMember} · 100%`,
      badgeVariant: 'direct',
      expandable: true,
      breakdown
    };
  }

  const isEqual = checkIfEqualSplit(expense);
  if (isEqual) {
    const perPerson = amount / splitBetween.length;
    const isEveryone =
      members.length > 1 &&
      splitBetween.length === members.length &&
      members.every(member => splitBetween.includes(member));

    let scopeLabel;
    if (isEveryone) {
      scopeLabel = 'Everyone';
    } else if (splitBetween.length === 2 && members.length > 2) {
      scopeLabel = `${splitBetween[0]} & ${splitBetween[1]}`;
    } else if (members.length > splitBetween.length) {
      scopeLabel = `${splitBetween.length} of ${members.length}`;
    } else {
      scopeLabel = `${splitBetween.length} ways`;
    }

    return {
      kind: 'equal',
      verb: 'paid',
      targetMember: '',
      badgeText: `${scopeLabel} · $${perPerson.toFixed(2)} ea`,
      badgeVariant: 'equal',
      expandable: true,
      breakdown
    };
  }

  return {
    kind: 'custom',
    verb: 'paid',
    targetMember: '',
    badgeText: `Custom · ${splitBetween.length} ways`,
    badgeVariant: 'custom',
    expandable: true,
    breakdown
  };
}
