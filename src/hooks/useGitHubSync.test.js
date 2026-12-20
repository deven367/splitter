import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_RETRIES,
  REQUEST_TIMEOUT_MS,
  SYNC_DELAY,
  classifyHttpStatus,
  connectionKeyFor,
  contentsUrl,
  createSyncEngine,
  validateGitHubConnection
} from './useGitHubSync';
import { groupRecordKey, readGroupRecord, writeGroupRecord } from '../utils/validation';
import { utf8ToBase64, base64ToUtf8 } from '../utils/helpers';

// --- test doubles -----------------------------------------------------------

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

const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status });

/**
 * Minimal fake of the GitHub Contents API for one or more repos.
 * files: { 'owner/repo': { 'data.json': { value, sha } } }
 * `override(req)` may return a Response (or a Promise) to inject failures.
 */
function fakeGitHub({ files = {}, repoMeta = {}, branches = ['main'] } = {}) {
  let shaCounter = 0;
  const calls = [];
  const state = { files, override: null };

  const handler = async (url, options = {}) => {
    const method = options.method || 'GET';
    const u = new URL(url);
    const body = options.body ? JSON.parse(options.body) : null;
    const req = { url, method, path: u.pathname, ref: u.searchParams.get('ref'), body };
    calls.push(req);
    if (state.override) {
      const res = await state.override(req);
      if (res) return res;
    }

    const contents = u.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/contents\/(.+)$/);
    if (contents) {
      const repo = decodeURIComponent(contents[1]);
      const filename = decodeURIComponent(contents[2]);
      const repoFiles = (state.files[repo] = state.files[repo] || {});
      const file = repoFiles[filename];
      if (method === 'GET') {
        if (!file) return json(404, { message: 'Not Found' });
        const content = typeof file.raw === 'string' ? utf8ToBase64(file.raw) : utf8ToBase64(JSON.stringify(file.value));
        return json(200, { sha: file.sha, content, encoding: 'base64' });
      }
      if (method === 'PUT') {
        if (file && body.sha !== file.sha) {
          return body.sha ? json(409, { message: 'does not match' }) : json(422, { message: 'Invalid request. "sha" wasn\'t supplied.' });
        }
        if (!file && body.sha) return json(409, { message: 'does not match' });
        const sha = `sha${++shaCounter}`;
        repoFiles[filename] = { value: JSON.parse(base64ToUtf8(body.content)), sha };
        return json(file ? 200 : 201, { content: { sha } });
      }
      if (method === 'DELETE') {
        if (!file) return json(404, { message: 'Not Found' });
        if (body.sha !== file.sha) return json(409, { message: 'does not match' });
        delete repoFiles[filename];
        return json(200, {});
      }
    }

    const repoMatch = u.pathname.match(/^\/repos\/([^/]+\/[^/]+)$/);
    if (repoMatch) {
      const meta = repoMeta[decodeURIComponent(repoMatch[1])];
      return meta ? json(200, meta) : json(404, { message: 'Not Found' });
    }
    const branchMatch = u.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/branches\/(.+)$/);
    if (branchMatch) {
      return branches.includes(decodeURIComponent(branchMatch[2])) ? json(200, { name: 'x' }) : json(404, { message: 'Branch not found' });
    }
    return json(500, { message: `unhandled ${method} ${url}` });
  };

  const fetchMock = vi.fn(handler);
  return { fetchMock, calls, state, file: (repo, name) => state.files[repo]?.[name] };
}

const REPO = 'me/data';
const CONFIG = { token: 'test-token-not-real', repo: REPO, branch: 'main' };
const KEY = connectionKeyFor(CONFIG);

const expense = (id, overrides = {}) => ({
  id, description: `E${id}`, amount: 10, paidBy: 'Alex', splitBetween: ['Alex', 'Sam'],
  splits: { Alex: 5, Sam: 5 }, splitType: 'equal', date: `2026-12-0${id}T00:00:00.000Z`, ...overrides
});

const puts = (calls, filename) => calls.filter(c => c.method === 'PUT' && (!filename || c.path.endsWith(`/${filename}`)));

let storage;
beforeEach(() => {
  vi.useFakeTimers();
  storage = memoryStorage();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(options = {}, config = CONFIG) {
  const gh = fakeGitHub(options);
  vi.stubGlobal('fetch', gh.fetchMock);
  const engine = createSyncEngine({ config, getStorage: () => storage });
  return { gh, engine };
}

// --- helpers ---------------------------------------------------------------

describe('request helpers', () => {
  it('classifies statuses for retry policy', () => {
    expect(classifyHttpStatus(409)).toBe('conflict');
    expect(classifyHttpStatus(422, '"sha" wasn\'t supplied')).toBe('conflict');
    expect(classifyHttpStatus(422, 'Invalid content')).toBe('validation');
    expect(classifyHttpStatus(401)).toBe('auth');
    expect(classifyHttpStatus(403)).toBe('auth');
    expect(classifyHttpStatus(502)).toBe('transient');
    expect(classifyHttpStatus(429)).toBe('transient');
  });

  it('encodes branch and filename segments', () => {
    expect(contentsUrl('me/data', 'data_a.json', 'feat/x y')).toBe(
      'https://api.github.com/repos/me/data/contents/data_a.json?ref=feat%2Fx%20y'
    );
  });

  it('treats invalid repos as local mode', () => {
    expect(connectionKeyFor({ token: 't', repo: 'bad repo', branch: 'main' })).toBe('local');
    expect(connectionKeyFor(CONFIG)).toBe('me/data#main');
  });
});

describe('validateGitHubConnection', () => {
  it('rejects malformed repo names before any request', async () => {
    const gh = fakeGitHub();
    vi.stubGlobal('fetch', gh.fetchMock);
    await expect(validateGitHubConnection({ token: 't', repo: 'me/data/../x', branch: 'main' })).rejects.toThrow(/owner\/repo/);
    expect(gh.fetchMock).not.toHaveBeenCalled();
  });

  it('reports repo visibility and checks the encoded branch', async () => {
    const gh = fakeGitHub({ repoMeta: { [REPO]: { private: false, full_name: REPO } }, branches: ['feat/x'] });
    vi.stubGlobal('fetch', gh.fetchMock);
    const meta = await validateGitHubConnection({ ...CONFIG, branch: 'feat/x' });
    expect(meta.isPrivate).toBe(false);
    expect(gh.calls[1].url).toBe('https://api.github.com/repos/me/data/branches/feat%2Fx');
  });

  it('distinguishes bad token, missing repo, and missing branch', async () => {
    const gh = fakeGitHub({ repoMeta: { [REPO]: { private: true } } });
    vi.stubGlobal('fetch', gh.fetchMock);
    await expect(validateGitHubConnection({ ...CONFIG, repo: 'me/other' })).rejects.toThrow(/not found/);
    await expect(validateGitHubConnection({ ...CONFIG, branch: 'dev' })).rejects.toThrow(/Branch "dev"/);
    gh.state.override = () => json(401, { message: 'Bad credentials' });
    await expect(validateGitHubConnection(CONFIG)).rejects.toMatchObject({ kind: 'auth' });
  });
});

// --- queue + persistence ------------------------------------------------------

describe('queueSync', () => {
  it('persists a dirty v2 record in local mode without network', () => {
    const { gh, engine } = setup({}, { token: '', repo: '', branch: 'main' });
    const result = engine.queueSync(['Alex'], [], 'Add member: Alex', 'default');
    expect(result.ok).toBe(true);
    expect(readGroupRecord(storage, 'default').record).toMatchObject({
      members: ['Alex'], dirty: true, revision: 1, connectionKey: 'local'
    });
    expect(engine.getSnapshot().status).toBe('local');
    expect(gh.fetchMock).not.toHaveBeenCalled();
  });

  it('debounces a PUT, then marks the record clean with the new SHA', async () => {
    const { gh, engine } = setup({ files: { [REPO]: { 'data.json': { value: { members: [], expenses: [] }, sha: 's0' } } } });
    await engine.loadGroupData('default');
    engine.queueSync(['Alex'], [], 'Add member: Alex', 'default');
    engine.queueSync(['Alex', 'Sam'], [], 'Add member: Sam', 'default');
    expect(engine.getSnapshot().status).toBe('pending');
    expect(puts(gh.calls)).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(SYNC_DELAY);
    const sent = puts(gh.calls, 'data.json');
    expect(sent).toHaveLength(1);
    expect(sent[0].body.sha).toBe('s0');
    expect(sent[0].body.message).toMatch(/Batch update \(2 changes\)/);
    expect(gh.file(REPO, 'data.json').value.members).toEqual(['Alex', 'Sam']);
    expect(readGroupRecord(storage, 'default').record).toMatchObject({ dirty: false, baseSha: 'sha1', pendingMessages: [] });
    expect(engine.getSnapshot().status).toBe('synced');
  });

  it('a newly queued edit cancels the "synced" flash so pending is never hidden', async () => {
    const { engine } = setup({ files: { [REPO]: { 'data.json': { value: {}, sha: 's0' } } } });
    await engine.loadGroupData('default');
    engine.queueSync(['A'], [], 'm1', 'default');
    await vi.advanceTimersByTimeAsync(SYNC_DELAY);
    expect(engine.getSnapshot().status).toBe('synced');
    engine.queueSync(['A', 'B'], [], 'm2', 'default');
    await vi.advanceTimersByTimeAsync(2000); // old flash timer would have fired here
    expect(engine.getSnapshot().status).toBe('pending');
  });
});

describe('conflict handling', () => {
  async function conflictSetup() {
    const ctx = setup({ files: { [REPO]: { 'data.json': { value: { members: ['Alex', 'Sam'], expenses: [] }, sha: 's0' } } } });
    await ctx.engine.loadGroupData('default');
    // Another device writes in the meantime.
    ctx.gh.state.files[REPO]['data.json'] = { value: { members: ['Alex', 'Sam', 'Kim'], expenses: [] }, sha: 'remote1' };
    ctx.engine.queueSync(['Alex', 'Sam'], [expense(1)], 'Add expense', 'default');
    await vi.advanceTimersByTimeAsync(SYNC_DELAY);
    return ctx;
  }

  it('pauses on 409, keeps the local snapshot, and exposes remote details', async () => {
    const { gh, engine } = await conflictSetup();
    const snap = engine.getSnapshot();
    expect(snap.status).toBe('conflict');
    expect(snap.conflicts[0]).toMatchObject({ group: 'default', remoteUsable: true });
    expect(snap.conflicts[0].remote.members).toContain('Kim');
    expect(readGroupRecord(storage, 'default').record).toMatchObject({ dirty: true, expenses: [expense(1)] });

    const before = puts(gh.calls).length;
    await vi.advanceTimersByTimeAsync(SYNC_DELAY * 20);
    expect(puts(gh.calls)).toHaveLength(before); // no retry loop
    await expect(engine.flushPendingSync('default')).rejects.toMatchObject({ kind: 'conflict' });
  });

  it('Merge combines members and expenses and writes on top of the remote SHA', async () => {
    const { gh, engine } = await conflictSetup();
    const merged = await engine.resolveConflict('default', 'merge');
    expect(merged.members).toEqual(['Alex', 'Sam', 'Kim']);
    expect(merged.expenses).toHaveLength(1);
    expect(puts(gh.calls).at(-1).body.sha).toBe('remote1');
    expect(gh.file(REPO, 'data.json').value.members).toEqual(['Alex', 'Sam', 'Kim']);
    expect(engine.getSnapshot().conflicts).toHaveLength(0);
  });

  it('Use Remote discards local edits; Keep Local overwrites remote', async () => {
    const first = await conflictSetup();
    const remote = await first.engine.resolveConflict('default', 'remote');
    expect(remote.members).toContain('Kim');
    expect(readGroupRecord(storage, 'default').record).toMatchObject({ dirty: false, baseSha: 'remote1', expenses: [] });
    expect(first.engine.getSnapshot().status).toBe('idle');

    storage = memoryStorage();
    const second = await conflictSetup();
    await second.engine.resolveConflict('default', 'local');
    expect(second.gh.file(REPO, 'data.json').value).toEqual({ members: ['Alex', 'Sam'], expenses: [expense(1)] });
  });
});

describe('retry policy', () => {
  it('stops on 401 without retrying and surfaces the error', async () => {
    const { gh, engine } = setup({ files: { [REPO]: { 'data.json': { value: {}, sha: 's0' } } } });
    await engine.loadGroupData('default');
    gh.state.override = (req) => (req.method === 'PUT' ? json(401, { message: 'Bad credentials' }) : null);
    engine.queueSync(['A'], [], 'm', 'default');
    await vi.advanceTimersByTimeAsync(SYNC_DELAY * 50);
    expect(puts(gh.calls)).toHaveLength(1);
    expect(engine.getSnapshot().status).toBe('error');
    expect(engine.getSnapshot().errors[0].message).toMatch(/Bad credentials/);
  });

  it('retries transient failures with bounded backoff', async () => {
    const { gh, engine } = setup({ files: { [REPO]: { 'data.json': { value: {}, sha: 's0' } } } });
    await engine.loadGroupData('default');
    gh.state.override = (req) => (req.method === 'PUT' ? json(503, { message: 'unavailable' }) : null);
    engine.queueSync(['A'], [], 'm', 'default');
    await vi.advanceTimersByTimeAsync(SYNC_DELAY * 100);
    expect(puts(gh.calls)).toHaveLength(MAX_RETRIES + 1);
    expect(engine.getSnapshot().errors[0]).toMatchObject({ retrying: false });
    expect(readGroupRecord(storage, 'default').record.dirty).toBe(true);
  });

  it('times out stalled requests', async () => {
    const { gh, engine } = setup();
    gh.state.override = (req) => new Promise((resolve, reject) => {
      // Never resolves unless aborted.
      req; // eslint-disable-line no-unused-expressions
      const signal = gh.fetchMock.mock.calls.at(-1)[1].signal;
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    });
    const load = engine.loadGroupData('default').catch(e => e);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    const error = await load;
    expect(error.message).toMatch(/timed out/);
    expect(error.kind).toBe('transient');
  });
});

describe('flushPendingSync', () => {
  it('awaits an in-flight PUT, then flushes newer edits before returning', async () => {
    const { gh, engine } = setup({ files: { [REPO]: { 'data.json': { value: {}, sha: 's0' } } } });
    await engine.loadGroupData('default');

    let release;
    gh.state.override = (req) => (req.method === 'PUT' && !release
      ? new Promise(resolve => { release = resolve; })
      : null);

    engine.queueSync(['A'], [], 'm1', 'default');
    await vi.advanceTimersByTimeAsync(SYNC_DELAY);
    expect(engine.getSnapshot().status).toBe('syncing');
    engine.queueSync(['A', 'B'], [], 'm2', 'default');

    let flushed = false;
    const flush = engine.flushPendingSync('default').then(() => { flushed = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(flushed).toBe(false);

    gh.state.override = null;
    release(json(200, { content: { sha: 's1' } }));
    gh.state.files[REPO]['data.json'] = { value: { members: ['A'], expenses: [] }, sha: 's1' };
    await flush;
    expect(flushed).toBe(true);
    expect(gh.file(REPO, 'data.json').value.members).toEqual(['A', 'B']);
    expect(readGroupRecord(storage, 'default').record).toMatchObject({ dirty: false, members: ['A', 'B'] });
  });

  it('never writes an older completed PUT over a newer local revision', async () => {
    const { gh, engine } = setup({ files: { [REPO]: { 'data.json': { value: {}, sha: 's0' } } } });
    await engine.loadGroupData('default');
    let release;
    gh.state.override = (req) => (req.method === 'PUT' ? new Promise(resolve => { release = resolve; }) : null);

    engine.queueSync(['old'], [], 'old', 'default');
    await vi.advanceTimersByTimeAsync(SYNC_DELAY);
    engine.queueSync(['new'], [], 'new', 'default');
    release(json(200, { content: { sha: 's1' } }));
    await vi.advanceTimersByTimeAsync(0);

    const record = readGroupRecord(storage, 'default').record;
    expect(record.members).toEqual(['new']);
    expect(record.dirty).toBe(true);
    expect(record.baseSha).toBe('s1');
  });

  it('propagates errors instead of swallowing them', async () => {
    const { gh, engine } = setup({ files: { [REPO]: { 'data.json': { value: {}, sha: 's0' } } } });
    await engine.loadGroupData('default');
    gh.state.override = (req) => (req.method === 'PUT' ? json(500, { message: 'boom' }) : null);
    engine.queueSync(['A'], [], 'm', 'default');
    await expect(engine.flushPendingSync('default')).rejects.toThrow(/boom/);
  });
});

// --- loading ---------------------------------------------------------------

describe('loadGroupData', () => {
  it('validates remote JSON before advancing the SHA', async () => {
    const { gh, engine } = setup({ files: { [REPO]: { 'data.json': { value: { members: 'oops' }, sha: 'bad' } } } });
    await expect(engine.loadGroupData('default')).rejects.toMatchObject({ kind: 'invalidData' });
    expect(engine._debug().conn.shas['data.json']).toBeUndefined();
    expect(readGroupRecord(storage, 'default').record).toBeNull();

    gh.state.files[REPO]['data.json'] = { raw: '{not json', sha: 'bad2' };
    await expect(engine.loadGroupData('default')).rejects.toThrow(/invalid/);
  });

  it('restores a persisted dirty snapshot after reload instead of fetching', async () => {
    writeGroupRecord(storage, 'default', {
      members: ['Offline'], expenses: [], dirty: true, baseSha: 's0', revision: 3,
      pendingMessages: ['Add member: Offline'], connectionKey: KEY
    });
    const { gh, engine } = setup({ files: { [REPO]: { 'data.json': { value: { members: ['Remote'] }, sha: 's0' } } } });
    const result = await engine.loadGroupData('default');
    expect(result).toMatchObject({ source: 'pending', members: ['Offline'] });
    expect(gh.calls.filter(c => c.method === 'GET')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(SYNC_DELAY);
    expect(puts(gh.calls)[0].body).toMatchObject({ sha: 's0', message: 'Add member: Offline' });
    expect(gh.file(REPO, 'data.json').value.members).toEqual(['Offline']);
  });

  it('seeds an empty repo from local data instead of overwriting it with []', async () => {
    writeGroupRecord(storage, 'default', {
      members: ['Alex', 'Sam'], expenses: [expense(1)], dirty: true, revision: 2, connectionKey: 'local'
    });
    storage.setItem('splitter_groups', JSON.stringify(['default', 'Trip']));
    const { gh, engine } = setup();

    await engine.loadGroups({ strict: true });
    expect(gh.file(REPO, 'groups.json').value).toEqual(['default', 'Trip']);

    const result = await engine.loadGroupData('default');
    expect(result).toMatchObject({ source: 'github', seeded: true, members: ['Alex', 'Sam'] });
    expect(gh.file(REPO, 'data.json').value.expenses).toHaveLength(1);
    expect(readGroupRecord(storage, 'default').record).toMatchObject({ dirty: false, connectionKey: KEY });
  });

  it('raises a conflict when local-mode edits meet different remote data', async () => {
    writeGroupRecord(storage, 'default', { members: ['Local'], expenses: [], dirty: true, revision: 1, connectionKey: 'local' });
    const { gh, engine } = setup({ files: { [REPO]: {
      'groups.json': { value: ['default'], sha: 'g0' },
      'data.json': { value: { members: ['Remote'], expenses: [] }, sha: 's0' }
    } } });
    await engine.loadGroups({ strict: true });
    const result = await engine.loadGroupData('default');
    expect(result.members).toEqual(['Local']);
    expect(engine.getSnapshot().status).toBe('conflict');
    expect(puts(gh.calls)).toHaveLength(0);
  });

  it('never initializes a data file for a group missing from groups.json', async () => {
    const { gh, engine } = setup({ files: { [REPO]: { 'groups.json': { value: ['default'], sha: 'g0' } } } });
    await engine.loadGroups({ strict: true });
    await expect(engine.loadGroupData('Ghost')).rejects.toMatchObject({ kind: 'notFound' });
    expect(puts(gh.calls)).toHaveLength(0);
  });

  it('drops responses that arrive after the connection changed', async () => {
    const { gh, engine } = setup({ files: { [REPO]: { 'data.json': { value: { members: ['A'] }, sha: 's0' } } } });
    let release;
    gh.state.override = () => new Promise(resolve => { release = resolve; });
    const load = engine.loadGroupData('default').catch(e => e);
    await vi.advanceTimersByTimeAsync(0);
    engine.setConnection({ token: '', repo: '', branch: 'main' });
    release(json(200, { sha: 's0', content: utf8ToBase64(JSON.stringify({ members: ['A'], expenses: [] })) }));
    const error = await load;
    expect(error.kind).toBe('stale');
    expect(storage.getItem(groupRecordKey('default'))).toBeNull();
  });
});

describe('connection scoping', () => {
  it('never flushes pending edits from repo A to repo B', async () => {
    const { gh, engine } = setup({ files: {
      [REPO]: { 'data.json': { value: {}, sha: 'a0' } },
      'me/other': { 'data.json': { value: {}, sha: 'b0' } }
    } });
    await engine.loadGroupData('default');
    engine.queueSync(['A-edit'], [], 'edit', 'default');
    engine.setConnection({ ...CONFIG, repo: 'me/other' });
    await vi.advanceTimersByTimeAsync(SYNC_DELAY * 5);
    expect(puts(gh.calls)).toHaveLength(0);
    expect(engine.getSnapshot().connectionKey).toBe('me/other#main');
    expect(engine.getPendingSnapshot('default')).toBeNull();
  });
});

// --- groups ----------------------------------------------------------------

describe('group lifecycle', () => {
  it('recovers from a groups.json 409 by reloading and re-applying', async () => {
    const { gh, engine } = setup({ files: { [REPO]: { 'groups.json': { value: ['default'], sha: 'g0' } } } });
    await engine.loadGroups({ strict: true });
    gh.state.files[REPO]['groups.json'] = { value: ['default', 'Other'], sha: 'g1' };
    await engine.createGroup('Trip');
    expect(gh.file(REPO, 'groups.json').value).toEqual(['default', 'Other', 'Trip']);
    expect(engine.getSnapshot().groups).toEqual(['default', 'Other', 'Trip']);
  });

  it('rejects a duplicate that only appears after reloading', async () => {
    const { gh, engine } = setup({ files: { [REPO]: { 'groups.json': { value: ['default'], sha: 'g0' } } } });
    await engine.loadGroups({ strict: true });
    gh.state.files[REPO]['groups.json'] = { value: ['default', 'trip'], sha: 'g1' };
    await expect(engine.createGroup('Trip')).rejects.toThrow(/already exists/);
  });

  it('serializes group mutations', async () => {
    const { gh, engine } = setup({ files: { [REPO]: { 'groups.json': { value: ['default'], sha: 'g0' } } } });
    await engine.loadGroups({ strict: true });
    await Promise.all([engine.createGroup('A'), engine.createGroup('B')]);
    expect(gh.file(REPO, 'groups.json').value).toEqual(['default', 'A', 'B']);
    expect(puts(gh.calls, 'groups.json')).toHaveLength(2); // no conflict retries needed
  });

  it('keeps data and pending edits when the groups.json update fails', async () => {
    const { gh, engine } = setup({ files: { [REPO]: {
      'groups.json': { value: ['default', 'Trip'], sha: 'g0' },
      'data_trip.json': { value: {}, sha: 't0' }
    } } });
    await engine.loadGroups({ strict: true });
    await engine.loadGroupData('Trip');
    engine.queueSync(['A'], [], 'edit', 'Trip');
    gh.state.override = (req) => (req.method === 'PUT' && req.path.endsWith('groups.json') ? json(500, { message: 'down' }) : null);

    await expect(engine.deleteGroup('Trip')).rejects.toThrow(/down/);
    expect(gh.file(REPO, 'data_trip.json')).toBeDefined();
    expect(readGroupRecord(storage, 'Trip').record.members).toEqual(['A']);
    expect(engine.getPendingSnapshot('Trip').members).toEqual(['A']);

    gh.state.override = null;
    await vi.advanceTimersByTimeAsync(SYNC_DELAY);
    expect(gh.file(REPO, 'data_trip.json').value.members).toEqual(['A']); // resumed
  });

  it('deletes listing first, then the file; failed file deletes are surfaced and retried idempotently', async () => {
    const { gh, engine } = setup({ files: { [REPO]: {
      'groups.json': { value: ['default', 'Trip'], sha: 'g0' },
      'data_trip.json': { value: {}, sha: 't0' }
    } } });
    await engine.loadGroups({ strict: true });
    gh.state.override = (req) => (req.method === 'DELETE' ? json(500, { message: 'nope' }) : null);

    await expect(engine.deleteGroup('Trip')).rejects.toMatchObject({ partial: true });
    expect(gh.file(REPO, 'groups.json').value).toEqual(['default']);
    expect(gh.file(REPO, 'data_trip.json')).toBeDefined();
    expect(JSON.parse(storage.getItem('splitter_pending_file_deletes'))).toEqual([{ connectionKey: KEY, group: 'Trip' }]);

    gh.state.override = null;
    await engine.loadGroups({ strict: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(gh.file(REPO, 'data_trip.json')).toBeUndefined();
    expect(JSON.parse(storage.getItem('splitter_pending_file_deletes'))).toEqual([]);
  });

  it('awaits an in-flight PUT before deleting a group', async () => {
    const { gh, engine } = setup({ files: { [REPO]: {
      'groups.json': { value: ['default', 'Trip'], sha: 'g0' },
      'data_trip.json': { value: {}, sha: 't0' }
    } } });
    await engine.loadGroups({ strict: true });
    await engine.loadGroupData('Trip');
    let release;
    gh.state.override = (req) => (req.method === 'PUT' && req.path.endsWith('data_trip.json')
      ? new Promise(resolve => { release = resolve; })
      : null);
    engine.queueSync(['A'], [], 'edit', 'Trip');
    await vi.advanceTimersByTimeAsync(SYNC_DELAY);

    const deletion = engine.deleteGroup('Trip');
    await vi.advanceTimersByTimeAsync(0);
    expect(puts(gh.calls, 'groups.json')).toHaveLength(0); // waiting on the data PUT

    gh.state.override = null;
    gh.state.files[REPO]['data_trip.json'] = { value: { members: ['A'] }, sha: 't1' };
    release(json(200, { content: { sha: 't1' } }));
    await deletion;
    expect(gh.file(REPO, 'groups.json').value).toEqual(['default']);
    expect(gh.file(REPO, 'data_trip.json')).toBeUndefined();
    expect(readGroupRecord(storage, 'Trip').record).toBeNull();
  });
});

describe('deleted groups', () => {
  it('does not resurrect a group deleted on another device', async () => {
    const { gh, engine } = setup({ files: { [REPO]: {
      'groups.json': { value: ['default', 'Trip'], sha: 'g0' },
      'data_trip.json': { value: {}, sha: 't0' }
    } } });
    await engine.loadGroups({ strict: true });
    await engine.loadGroupData('Trip');
    engine.queueSync(['A'], [], 'edit', 'Trip');
    // Another device deletes the group before our debounce fires.
    gh.state.files[REPO]['groups.json'] = { value: ['default'], sha: 'g1' };
    delete gh.state.files[REPO]['data_trip.json'];
    await engine.loadGroups({ strict: true });
    await vi.advanceTimersByTimeAsync(SYNC_DELAY * 5);
    expect(puts(gh.calls, 'data_trip.json')).toHaveLength(0);
    expect(gh.file(REPO, 'data_trip.json')).toBeUndefined();
    expect(engine.getSnapshot().errors[0].message).toMatch(/deleted on another device/);
  });

  it('does not resurrect clean cached data when a deleted group name is recreated', async () => {
    writeGroupRecord(storage, 'Trip', {
      members: ['OldMember'],
      expenses: [],
      dirty: false,
      baseSha: 'old-sha',
      revision: 1,
      pendingMessages: [],
      connectionKey: KEY
    });
    const { gh, engine } = setup({ files: { [REPO]: {
      'groups.json': { value: ['default', 'Trip'], sha: 'g1' }
    } } });
    await engine.loadGroups({ strict: true });
    const loaded = await engine.loadGroupData('Trip');
    expect(loaded.members).toEqual([]);
    expect(gh.file(REPO, 'data_trip.json').value).toEqual({ members: [], expenses: [] });
  });
});

describe('review regression guards', () => {
  it('preserves legacy local-only data instead of overwriting on first connect', async () => {
    storage.setItem('splitter_default_members', JSON.stringify(['LocalOnly']));
    storage.setItem('splitter_default_expenses', JSON.stringify([]));
    const { engine } = setup({ files: { [REPO]: {
      'groups.json': { value: ['default'], sha: 'g0' },
      'data.json': { value: { members: ['RemoteMember'], expenses: [] }, sha: 'd0' }
    } } });
    await engine.loadGroups({ strict: true });
    const loaded = await engine.loadGroupData('default');
    expect(loaded.members).toEqual(['LocalOnly']);
    expect(engine.getSnapshot().conflicts).toHaveLength(1);
    expect(engine.getSnapshot().conflicts[0]).toMatchObject({ group: 'default', remoteUsable: true });
  });

  it('sends cache: no-store on GitHub API requests', async () => {
    const fetchSpy = vi.fn(async () => json(200, { content: utf8ToBase64(JSON.stringify(['default'])), sha: 'g0' }));
    vi.stubGlobal('fetch', fetchSpy);
    const engine = createSyncEngine({ storage, config: CONFIG });
    await engine.loadGroups({ strict: true });
    expect(fetchSpy).toHaveBeenCalled();
    expect(fetchSpy.mock.calls[0][1].cache).toBe('no-store');
  });

  it('adopts remote SHA cleanly on 409 when remote already equals local snapshot', async () => {
    const { gh, engine } = setup({ files: { [REPO]: {
      'groups.json': { value: ['default'], sha: 'g0' },
      'data.json': { value: { members: ['A'], expenses: [] }, sha: 'd0' }
    } } });
    await engine.loadGroups({ strict: true });
    await engine.loadGroupData('default');
    engine.queueSync(['A', 'B'], [], 'Add B', 'default');
    // Simulate earlier PUT succeeding remotely while client got 409 on retry.
    gh.state.files[REPO]['data.json'] = { value: { members: ['A', 'B'], expenses: [] }, sha: 'd1' };
    await vi.advanceTimersByTimeAsync(SYNC_DELAY);
    expect(engine.getSnapshot().conflicts).toHaveLength(0);
    expect(engine.getSnapshot().status).toBe('idle');
    expect(readGroupRecord(storage, 'default').record).toMatchObject({ dirty: false, baseSha: 'd1' });
  });
});
