import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isGroupEditable, loadGroupWithFallback } from './useAppState';
import { SYNC_DELAY, connectionKeyFor, createSyncEngine } from './useGitHubSync';
import { writeGroupRecord } from '../utils/validation';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    key: (i) => Array.from(map.keys())[i] ?? null,
    get length() { return map.size; }
  };
}

function fakeEngine(overrides = {}) {
  return {
    isConnected: () => true,
    flushPendingSync: vi.fn(async () => {}),
    loadGroupData: vi.fn(async () => ({ source: 'github', members: ['R'], expenses: [] })),
    readLocalSnapshot: vi.fn(() => ({ members: ['L'], expenses: [] })),
    ...overrides
  };
}

describe('isGroupEditable', () => {
  const base = { isLoading: false, loadedGroup: 'Trip', loadedConnectionKey: 'k', currentGroup: 'Trip', connectionKey: 'k' };
  it('allows edits only when the active group + connection finished loading', () => {
    expect(isGroupEditable(base)).toBe(true);
    expect(isGroupEditable({ ...base, isLoading: true })).toBe(false);
    expect(isGroupEditable({ ...base, currentGroup: 'Other' })).toBe(false);
    expect(isGroupEditable({ ...base, connectionKey: 'k2' })).toBe(false);
    expect(isGroupEditable({ ...base, loadedGroup: null })).toBe(false);
  });
});

describe('loadGroupWithFallback', () => {
  it('returns the engine result when it succeeds', async () => {
    const engine = fakeEngine();
    const result = await loadGroupWithFallback(engine, 'Trip');
    expect(result).toMatchObject({ kind: 'ok', source: 'github', members: ['R'], stale: false });
    expect(engine.flushPendingSync).not.toHaveBeenCalled();
  });

  it('strict mode flushes first and propagates flush failures without pulling', async () => {
    const engine = fakeEngine({ flushPendingSync: vi.fn(async () => { throw new Error('conflict'); }) });
    await expect(loadGroupWithFallback(engine, 'Trip', { strict: true })).rejects.toThrow('conflict');
    expect(engine.loadGroupData).not.toHaveBeenCalled();
  });

  it('strict mode propagates load failures even when superseded', async () => {
    const engine = fakeEngine({ loadGroupData: vi.fn(async () => { throw new Error('401'); }) });
    await expect(loadGroupWithFallback(engine, 'Trip', { strict: true, isCurrent: () => false })).rejects.toThrow('401');
  });

  it('falls back to the validated local copy with a visible reason', async () => {
    const engine = fakeEngine({ loadGroupData: vi.fn(async () => { throw new Error('offline'); }) });
    const result = await loadGroupWithFallback(engine, 'Trip');
    expect(result).toMatchObject({ kind: 'fallback', source: 'local', members: ['L'] });
    expect(result.error).toMatch(/offline/);
  });

  it('blocks editing when neither GitHub nor local data is usable', async () => {
    const engine = fakeEngine({
      loadGroupData: vi.fn(async () => { throw new Error('remote invalid'); }),
      readLocalSnapshot: vi.fn(() => ({ error: 'Corrupt local data' }))
    });
    const result = await loadGroupWithFallback(engine, 'Trip');
    expect(result.kind).toBe('blocked');
    expect(result.error).toMatch(/remote invalid.*Corrupt local data/);
  });

  it('marks superseded requests stale so callers skip state updates', async () => {
    let current = true;
    const engine = fakeEngine({
      loadGroupData: vi.fn(async () => {
        current = false; // user switched groups mid-request
        return { source: 'github', members: ['R'], expenses: [] };
      })
    });
    const result = await loadGroupWithFallback(engine, 'Trip', { isCurrent: () => current });
    expect(result.stale).toBe(true);
  });
});

describe('durable local persistence through the real engine', () => {
  let storage;
  beforeEach(() => {
    vi.useFakeTimers();
    storage = memoryStorage();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('local mode reads legacy keys and migrates them to a v2 record', async () => {
    storage.setItem('splitter_default_members', JSON.stringify(['Alex']));
    storage.setItem('splitter_default_expenses', JSON.stringify([]));
    const engine = createSyncEngine({ config: {}, getStorage: () => storage });
    const result = await loadGroupWithFallback(engine, 'default');
    expect(result).toMatchObject({ kind: 'ok', source: 'local', members: ['Alex'] });
    expect(storage.getItem('splitter_default_members')).toBeNull();
    expect(JSON.parse(storage.getItem('splitter_v2_default'))).toMatchObject({ version: 2, members: ['Alex'] });
  });

  it('offline GitHub edits survive a reload and are uploaded instead of being overwritten', async () => {
    const config = { token: 'test-token-not-real', repo: 'me/data', branch: 'main' };
    writeGroupRecord(storage, 'default', {
      members: ['Offline'], expenses: [], dirty: true, baseSha: 's0', revision: 2,
      pendingMessages: ['Add member: Offline'], connectionKey: connectionKeyFor(config)
    });
    const fetchMock = vi.fn(async (url, options = {}) => {
      if ((options.method || 'GET') === 'PUT') {
        return new Response(JSON.stringify({ content: { sha: 's1' } }), { status: 200 });
      }
      return new Response(JSON.stringify({ message: 'should not GET' }), { status: 500 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const engine = createSyncEngine({ config, getStorage: () => storage });
    const result = await loadGroupWithFallback(engine, 'default');
    expect(result).toMatchObject({ kind: 'ok', source: 'pending', members: ['Offline'] });

    await vi.advanceTimersByTimeAsync(SYNC_DELAY);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.getItem('splitter_v2_default'))).toMatchObject({ dirty: false, baseSha: 's1' });
  });

  it('surfaces corrupt local data in local mode as a blocking error', async () => {
    storage.setItem('splitter_v2_default', '{corrupt');
    const engine = createSyncEngine({ config: {}, getStorage: () => storage });
    const result = await loadGroupWithFallback(engine, 'default');
    expect(result.kind).toBe('blocked');
  });

  it('surfaces quota errors from queueSync without throwing', () => {
    const engine = createSyncEngine({ config: {}, getStorage: () => storage });
    storage.setItem = () => { throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); };
    const result = engine.queueSync(['A'], [], 'm', 'default');
    expect(result.ok).toBe(false);
    expect(engine.getSnapshot()).toMatchObject({ status: 'error' });
    expect(engine.getSnapshot().storageError).toMatch(/storage full/);
  });
});
