import { useState, useEffect, useRef } from 'react';
import { utf8ToBase64, base64ToUtf8, getDataFilename } from '../utils/helpers';
import {
  safeJsonParse,
  validateGroups,
  validateSnapshot,
  mergeSnapshots,
  snapshotsEqual,
  readGroupRecord,
  writeGroupRecord,
  removeGroupRecord,
  isValidRepo,
  isValidBranch
} from '../utils/validation';

export const SYNC_DELAY = 3000;
export const SYNCED_FLASH_MS = 2000;
export const MAX_RETRIES = 3;
export const REQUEST_TIMEOUT_MS = 15000;
const API = 'https://api.github.com';
const GROUPS_FILE = 'groups.json';
const GROUPS_KEY = 'splitter_groups';
const PENDING_DELETES_KEY = 'splitter_pending_file_deletes';
const LOCAL_KEY = 'local';

// ---------------------------------------------------------------------------
// GitHub request helpers
// ---------------------------------------------------------------------------

export class GitHubError extends Error {
  constructor(message, { status = null, kind = 'unknown', partial = false } = {}) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
    this.kind = kind;
    this.partial = partial;
  }
}

/**
 * Map an HTTP status (and GitHub message) to a retry class.
 * conflict: stale SHA; auth/validation: permanent; transient: retry with backoff.
 */
export function classifyHttpStatus(status, message = '') {
  if (status === 409) return 'conflict';
  if (status === 422 && /sha/i.test(message)) return 'conflict';
  if (status === 401 || status === 403) return 'auth';
  if (status === 404) return 'notFound';
  if (status === 422 || status === 400) return 'validation';
  if (status === 429 || status >= 500) return 'transient';
  return 'validation';
}

async function toGitHubError(response, fallbackMessage) {
  let message = '';
  try {
    const body = await response.json();
    if (body && typeof body.message === 'string') message = body.message;
  } catch {
    // Non-JSON error body.
  }
  const kind = classifyHttpStatus(response.status, message);
  const text = message
    ? `${fallbackMessage}: ${message} (HTTP ${response.status})`
    : `${fallbackMessage} (HTTP ${response.status})`;
  return new GitHubError(text, { status: response.status, kind });
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { cache: 'no-store', ...options, signal: controller.signal });
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new GitHubError('GitHub request timed out', { kind: 'transient' });
    }
    throw new GitHubError(`Network error: ${error?.message || 'request failed'}`, { kind: 'transient' });
  } finally {
    clearTimeout(timer);
  }
}

function repoPath(repo) {
  return repo.split('/').map(encodeURIComponent).join('/');
}

export function contentsUrl(repo, filename, branch) {
  const base = `${API}/repos/${repoPath(repo)}/contents/${encodeURIComponent(filename)}`;
  return branch ? `${base}?ref=${encodeURIComponent(branch)}` : base;
}

function authHeaders(token, withBody = false) {
  const headers = {
    'Authorization': `Bearer ${token}`,
    'Accept': 'application/vnd.github.v3+json'
  };
  if (withBody) headers['Content-Type'] = 'application/json';
  return headers;
}

export function normalizeConfig(config) {
  const token = typeof config?.token === 'string' ? config.token.trim() : '';
  const repo = typeof config?.repo === 'string' ? config.repo.trim() : '';
  const branch = (typeof config?.branch === 'string' && config.branch.trim()) || 'main';
  if (!token || !isValidRepo(repo) || !isValidBranch(branch)) {
    return { token: '', repo: '', branch };
  }
  return { token, repo, branch };
}

export function connectionKeyFor(config) {
  const c = normalizeConfig(config);
  return c.token && c.repo ? `${c.repo}#${c.branch}` : LOCAL_KEY;
}

/**
 * Verify a proposed connection BEFORE it is saved: token works, repository is
 * reachable, branch exists. Returns repo visibility so callers can warn when
 * the destination is public.
 */
export async function validateGitHubConnection(config) {
  const token = typeof config?.token === 'string' ? config.token.trim() : '';
  const repo = typeof config?.repo === 'string' ? config.repo.trim() : '';
  const branch = (typeof config?.branch === 'string' && config.branch.trim()) || 'main';

  if (!token) throw new GitHubError('Please enter a GitHub token', { kind: 'validation' });
  if (!isValidRepo(repo)) {
    throw new GitHubError('Repository must look like owner/repo (letters, numbers, ".", "-", "_")', { kind: 'validation' });
  }
  if (!isValidBranch(branch)) throw new GitHubError('Invalid branch name', { kind: 'validation' });

  const repoResponse = await fetchWithTimeout(`${API}/repos/${repoPath(repo)}`, { headers: authHeaders(token) });
  if (repoResponse.status === 401) {
    throw new GitHubError('GitHub rejected the token (401). Check that it is valid and not expired.', { status: 401, kind: 'auth' });
  }
  if (repoResponse.status === 403 || repoResponse.status === 404) {
    throw new GitHubError(`Repository "${repo}" was not found, or the token has no access to it.`, { status: repoResponse.status, kind: 'notFound' });
  }
  if (!repoResponse.ok) throw await toGitHubError(repoResponse, 'Could not verify repository');
  const meta = await repoResponse.json();

  const branchResponse = await fetchWithTimeout(
    `${API}/repos/${repoPath(repo)}/branches/${encodeURIComponent(branch)}`,
    { headers: authHeaders(token) }
  );
  if (branchResponse.status === 404) {
    throw new GitHubError(
      `Branch "${branch}" was not found in ${repo}. Empty repositories need an initial commit (e.g. a README) first.`,
      { status: 404, kind: 'notFound' }
    );
  }
  if (!branchResponse.ok) throw await toGitHubError(branchResponse, 'Could not verify branch');

  return {
    repo,
    branch,
    fullName: meta?.full_name || repo,
    isPrivate: meta?.private !== false,
    defaultBranch: meta?.default_branch || null
  };
}

function commitMessageFor(messages) {
  if (messages.length === 0) return 'Update data';
  if (messages.length === 1) return messages[0];
  return `Batch update (${messages.length} changes):\n- ${messages.join('\n- ')}`;
}

function decodeContent(data) {
  if (!data || typeof data.content !== 'string' || (data.encoding && data.encoding !== 'base64')) {
    return { ok: false, error: 'File content is missing or too large for the Contents API' };
  }
  try {
    return { ok: true, text: base64ToUtf8(data.content) };
  } catch (error) {
    return { ok: false, error: `Could not decode file: ${error.message}` };
  }
}

const isLocalOrigin = (key) => key === null || key === undefined || key === LOCAL_KEY;
const isEmptySnapshot = (s) => !s || ((s.members || []).length === 0 && (s.expenses || []).length === 0);

// ---------------------------------------------------------------------------
// Sync engine (plain JS; the React hook below is a thin wrapper)
// ---------------------------------------------------------------------------

export function createSyncEngine({ config: initialConfig, getStorage = () => globalThis.localStorage } = {}) {
  const storage = () => getStorage();
  const listeners = new Set();

  const newConnection = (config, epoch) => ({
    config,
    key: connectionKeyFor(config),
    epoch,
    shas: {},
    groupsSha: null,
    pending: new Map(),
    loads: new Map(),
    groupsLoad: null
  });

  let conn = newConnection(normalizeConfig(initialConfig), 0);
  let groups = readLocalGroups();
  let groupsReady = !isConnected(conn);
  let groupsError = null;
  let storageError = null;
  let syncedFlash = false;
  let syncedTimer = null;
  let opChain = Promise.resolve();
  let groupOpBusy = 0;
  let snapshot = null;

  function isConnected(c = conn) {
    return Boolean(c.config.token && c.config.repo);
  }

  function readLocalGroups() {
    let raw = null;
    try {
      raw = storage().getItem(GROUPS_KEY);
    } catch {
      return ['default'];
    }
    if (raw == null) return ['default'];
    const parsed = safeJsonParse(raw);
    const result = parsed.ok ? validateGroups(parsed.value) : { ok: false };
    return result.ok ? result.groups : ['default'];
  }

  function setGroupsLocal(list) {
    groups = list;
    try {
      storage().setItem(GROUPS_KEY, JSON.stringify(list));
    } catch (error) {
      storageError = `Could not save groups on this device: ${error.message}`;
    }
  }

  function persist(group, record) {
    const result = writeGroupRecord(storage(), group, record);
    storageError = result.ok ? null : result.error;
    return result.ok;
  }

  // -- status ---------------------------------------------------------------

  function computeStatus() {
    if (!isConnected()) return storageError ? 'error' : 'local';
    const entries = Array.from(conn.pending.values());
    if (entries.some(e => e.state === 'conflict')) return 'conflict';
    if (storageError || entries.some(e => e.state === 'error' || e.state === 'retrying')) return 'error';
    if (entries.some(e => e.inFlight)) return 'syncing';
    if (entries.some(e => e.messages.length > 0)) return 'pending';
    if (syncedFlash) return 'synced';
    return 'idle';
  }

  function buildSnapshot() {
    const entries = Array.from(conn.pending.values());
    return {
      config: conn.config,
      connectionKey: conn.key,
      isConnected: isConnected(),
      groups,
      groupsReady,
      groupsError,
      storageError,
      groupOpBusy: groupOpBusy > 0,
      status: computeStatus(),
      conflicts: entries
        .filter(e => e.state === 'conflict')
        .map(e => ({
          group: e.group,
          local: e.snapshot,
          remote: e.conflict?.remote || null,
          remoteExists: e.conflict?.remoteExists !== false,
          error: e.conflict?.error || null,
          remoteUsable: Boolean(e.conflict && e.conflict.remote && !e.conflict.error)
        })),
      errors: entries
        .filter(e => (e.state === 'error' || e.state === 'retrying') && e.error)
        .map(e => ({ group: e.group, message: e.error, retrying: e.state === 'retrying' }))
    };
  }

  function notify() {
    snapshot = buildSnapshot();
    listeners.forEach(listener => listener(snapshot));
  }

  function flashSynced() {
    syncedFlash = true;
    if (syncedTimer) clearTimeout(syncedTimer);
    syncedTimer = setTimeout(() => {
      syncedTimer = null;
      syncedFlash = false;
      notify();
    }, SYNCED_FLASH_MS);
  }

  function clearSyncedFlash() {
    if (syncedTimer) clearTimeout(syncedTimer);
    syncedTimer = null;
    syncedFlash = false;
  }

  // -- HTTP primitives bound to a connection ----------------------------------

  async function getFile(c, filename) {
    const { token, repo, branch } = c.config;
    const response = await fetchWithTimeout(contentsUrl(repo, filename, branch), { headers: authHeaders(token) });
    if (response.status === 404) return { exists: false };
    if (!response.ok) throw await toGitHubError(response, `Failed to load ${filename}`);
    const data = await response.json();
    const decoded = decodeContent(data);
    return { exists: true, sha: data.sha || null, decoded };
  }

  async function putFile(c, filename, content, message, sha) {
    const { token, repo, branch } = c.config;
    const body = { message, content: utf8ToBase64(JSON.stringify(content, null, 2)), branch };
    if (sha) body.sha = sha;
    const response = await fetchWithTimeout(contentsUrl(repo, filename), {
      method: 'PUT',
      headers: authHeaders(token, true),
      body: JSON.stringify(body)
    });
    if (!response.ok) throw await toGitHubError(response, `Failed to save ${filename}`);
    const result = await response.json();
    return result?.content?.sha || null;
  }

  // Fetch + decode + validate a data file. SHA is returned, never stored here.
  async function fetchRemoteSnapshot(c, filename) {
    const file = await getFile(c, filename);
    if (!file.exists) return { exists: false };
    if (!file.decoded.ok) return { exists: true, sha: file.sha, error: file.decoded.error };
    const parsed = safeJsonParse(file.decoded.text);
    if (!parsed.ok) return { exists: true, sha: file.sha, error: parsed.error };
    const result = validateSnapshot(parsed.value);
    if (!result.ok) return { exists: true, sha: file.sha, error: result.errors.join('; ') };
    return { exists: true, sha: file.sha, snapshot: result.snapshot };
  }

  function baseShaFor(c, group, record) {
    const filename = getDataFilename(group);
    if (c.shas[filename]) return c.shas[filename];
    if (record && record.connectionKey === c.key) return record.baseSha;
    return null;
  }

  // -- pending queue ----------------------------------------------------------

  function getEntry(c, group) {
    let entry = c.pending.get(group);
    if (!entry) {
      entry = {
        group,
        snapshot: { members: [], expenses: [] },
        revision: 0,
        messages: [],
        timerId: null,
        inFlight: null,
        state: 'idle',
        error: null,
        retries: 0,
        conflict: null
      };
      c.pending.set(group, entry);
    }
    return entry;
  }

  function schedule(c, entry, delay) {
    if (entry.timerId) clearTimeout(entry.timerId);
    entry.timerId = setTimeout(() => {
      entry.timerId = null;
      if (c === conn) performSync(c, entry.group);
    }, delay);
  }

  function clearEntryTimer(entry) {
    if (entry.timerId) clearTimeout(entry.timerId);
    entry.timerId = null;
  }

  async function loadConflictDetails(c, entry) {
    const filename = getDataFilename(entry.group);
    try {
      const remote = await fetchRemoteSnapshot(c, filename);
      if (c !== conn) return;
      if (remote.exists && !remote.error && remote.snapshot && snapshotsEqual(entry.snapshot, remote.snapshot)) {
        // The earlier PUT already succeeded on GitHub (e.g., dropped response): adopt remote SHA cleanly.
        c.shas[filename] = remote.sha;
        const { record: persisted } = readGroupRecord(storage(), entry.group);
        if (!persisted || persisted.revision <= entry.revision) {
          persist(entry.group, {
            ...remote.snapshot,
            dirty: false,
            baseSha: remote.sha,
            revision: entry.revision,
            pendingMessages: [],
            connectionKey: c.key
          });
        }
        entry.state = 'idle';
        entry.messages = [];
        entry.conflict = null;
        entry.error = null;
        entry.retries = 0;
        return;
      }
      entry.conflict = remote.exists
        ? { remoteExists: true, remote: remote.snapshot || null, remoteSha: remote.sha, error: remote.error || null }
        : { remoteExists: false, remote: null, remoteSha: null, error: null };
    } catch (error) {
      entry.conflict = { remoteExists: true, remote: null, remoteSha: null, error: `Could not load remote copy: ${error.message}` };
    }
  }

  async function handleSyncError(c, entry, error) {
    const kind = error instanceof GitHubError ? error.kind : 'transient';
    if (kind === 'conflict') {
      entry.state = 'conflict';
      entry.error = null;
      clearEntryTimer(entry);
      await loadConflictDetails(c, entry);
      return;
    }
    if (kind === 'transient') {
      entry.retries += 1;
      if (entry.retries <= MAX_RETRIES) {
        entry.state = 'retrying';
        entry.error = `${error.message} — retrying (${entry.retries}/${MAX_RETRIES})`;
        schedule(c, entry, SYNC_DELAY * 2 ** (entry.retries - 1));
        return;
      }
      entry.state = 'error';
      entry.error = `${error.message} — gave up after ${MAX_RETRIES} retries. Press Sync to retry.`;
      return;
    }
    // auth / validation / notFound: permanent until the user acts
    entry.state = 'error';
    entry.error = error.message;
    clearEntryTimer(entry);
  }

  const BLOCKING_STATES = new Set(['conflict', 'error', 'blocked']);

  function performSync(c, group) {
    const entry = c.pending.get(group);
    if (!entry) return Promise.resolve();
    if (entry.inFlight) return entry.inFlight;
    if (entry.messages.length === 0 || BLOCKING_STATES.has(entry.state) || c !== conn) {
      return Promise.resolve();
    }
    if (!isConnected(c)) {
      entry.messages = [];
      return Promise.resolve();
    }
    if (groupsReady && !groups.includes(group)) {
      // Deleted on another device: never resurrect its data file.
      clearEntryTimer(entry);
      entry.state = 'error';
      entry.error = 'This group was deleted on another device. Its unsynced changes remain only on this device.';
      notify();
      return Promise.resolve();
    }

    clearEntryTimer(entry);
    const filename = getDataFilename(group);
    const messages = entry.messages.slice();
    entry.messages = [];
    const sentSnapshot = entry.snapshot;
    const sentRevision = entry.revision;
    entry.state = 'syncing';

    const promise = (async () => {
      try {
        const record = readGroupRecord(storage(), group).record;
        const sha = await putFile(c, filename, sentSnapshot, commitMessageFor(messages), baseShaFor(c, group, record));
        if (c !== conn) return;
        c.shas[filename] = sha;
        entry.retries = 0;
        entry.error = null;
        const latest = readGroupRecord(storage(), group).record;
        if (entry.messages.length === 0 && entry.revision === sentRevision) {
          // Never write an older snapshot over a newer local revision.
          if (!latest || latest.revision <= sentRevision) {
            persist(group, {
              ...sentSnapshot,
              dirty: false,
              baseSha: sha,
              revision: sentRevision,
              pendingMessages: [],
              connectionKey: c.key
            });
          }
          entry.state = 'idle';
          if (c.pending.get(group) === entry) c.pending.delete(group);
          flashSynced();
        } else {
          if (latest) persist(group, { ...latest, baseSha: sha, connectionKey: c.key });
          entry.state = 'pending';
        }
      } catch (error) {
        if (c !== conn) return;
        entry.messages = [...messages, ...entry.messages];
        await handleSyncError(c, entry, error);
      } finally {
        entry.inFlight = null;
        if (
          c === conn &&
          c.pending.get(group) === entry &&
          entry.state === 'pending' &&
          entry.messages.length > 0 &&
          !entry.timerId
        ) {
          schedule(c, entry, SYNC_DELAY);
        }
        notify();
      }
    })();

    entry.inFlight = promise;
    notify();
    return promise;
  }

  function nextRevision(c, group, record) {
    const entry = c.pending.get(group);
    return Math.max(record?.revision || 0, entry?.revision || 0) + 1;
  }

  /**
   * Persist a complete snapshot locally (always) and queue it for GitHub.
   * Returns { ok, error } so storage failures are visible but never throw.
   */
  function queueSync(members, expenses, message, group) {
    const c = conn;
    clearSyncedFlash();
    const record = readGroupRecord(storage(), group).record;
    const revision = nextRevision(c, group, record);

    if (!isConnected(c)) {
      const ok = persist(group, {
        members, expenses, dirty: true, baseSha: null, revision, pendingMessages: [], connectionKey: LOCAL_KEY
      });
      notify();
      return { ok, error: ok ? null : storageError };
    }

    const entry = getEntry(c, group);
    entry.snapshot = { members, expenses };
    entry.revision = revision;
    entry.messages.push(message);

    const ok = persist(group, {
      members,
      expenses,
      dirty: true,
      baseSha: baseShaFor(c, group, record),
      revision,
      pendingMessages: entry.messages.slice(),
      connectionKey: c.key
    });

    if (entry.state === 'idle' || entry.state === 'pending') {
      entry.state = 'pending';
      schedule(c, entry, SYNC_DELAY);
    }
    // 'syncing' reschedules from performSync's finally block; 'retrying' keeps
    // its backoff timer; 'conflict'/'error'/'blocked' stay paused.
    notify();
    return { ok, error: ok ? null : storageError };
  }

  function getPendingSnapshot(group) {
    const entry = conn.pending.get(group);
    if (!entry) return null;
    if (entry.messages.length > 0 || entry.inFlight || entry.state === 'conflict' || entry.state === 'blocked' || entry.state === 'error') {
      return entry.snapshot;
    }
    return null;
  }

  /**
   * Push a group's pending snapshot now, awaiting any in-flight PUT. Throws if
   * the group is still unsynced afterwards (conflict, auth error, network).
   */
  async function flushPendingSync(group) {
    const c = conn;
    const entry = c.pending.get(group);
    if (!entry) return;
    clearEntryTimer(entry);
    if (entry.inFlight) await entry.inFlight;

    for (let attempt = 0; attempt < 3; attempt++) {
      if (c !== conn) throw new GitHubError('Connection changed during sync', { kind: 'stale' });
      if (c.pending.get(group) !== entry) return;
      if (entry.state === 'conflict') break;
      if (entry.state === 'blocked') throw new GitHubError('This group is being deleted', { kind: 'blocked' });
      if (entry.messages.length === 0) break;
      if (entry.state === 'error' || entry.state === 'retrying') {
        entry.state = 'pending';
        entry.retries = 0;
      }
      clearEntryTimer(entry);
      await performSync(c, group);
    }

    if (c.pending.get(group) !== entry) return;
    if (entry.state === 'conflict') {
      throw new GitHubError('Sync conflict: choose Keep Local, Use Remote, or Merge first', { kind: 'conflict' });
    }
    if (entry.messages.length > 0 || entry.state === 'error' || entry.state === 'retrying') {
      throw new GitHubError(entry.error || 'Local changes could not be uploaded', { kind: 'pending' });
    }
  }

  function restorePending(c, group, record) {
    const entry = getEntry(c, group);
    entry.snapshot = { members: record.members, expenses: record.expenses };
    entry.revision = record.revision;
    entry.messages = record.pendingMessages.length ? record.pendingMessages.slice() : ['Sync offline changes'];
    const filename = getDataFilename(group);
    if (record.baseSha && !c.shas[filename]) c.shas[filename] = record.baseSha;
    entry.state = 'pending';
    schedule(c, entry, SYNC_DELAY);
    notify();
    return entry;
  }

  async function fetchAndReconcile(c, group) {
    const filename = getDataFilename(group);
    const startRevision = readGroupRecord(storage(), group).record?.revision ?? 0;
    const remote = await fetchRemoteSnapshot(c, filename);
    if (c !== conn) throw new GitHubError('Connection changed while loading', { kind: 'stale' });

    const { record: current } = readGroupRecord(storage(), group);
    const entryNow = c.pending.get(group);
    if ((current?.revision ?? 0) !== startRevision || (entryNow && entryNow.messages.length > 0)) {
      // A local edit landed while we were fetching: keep it, do not overwrite.
      const snap = entryNow?.snapshot || current || { members: [], expenses: [] };
      return { source: 'pending', members: snap.members, expenses: snap.expenses };
    }

    const usableLocal = current && (current.connectionKey === c.key || isLocalOrigin(current.connectionKey))
      ? current
      : null;

    if (!remote.exists) {
      if (!groups.includes(group)) {
        throw new GitHubError(`Group "${group}" no longer exists`, { kind: 'notFound' });
      }
      // Never replace unsynced or local-only data with an empty file, but do not resurrect
      // a previously synced clean cache for a group that was deleted and later recreated.
      const canSeedFromLocal = usableLocal && (usableLocal.dirty || isLocalOrigin(usableLocal.connectionKey));
      const seed = canSeedFromLocal
        ? { members: usableLocal.members, expenses: usableLocal.expenses }
        : { members: [], expenses: [] };
      const seeded = !isEmptySnapshot(seed);
      const sha = await putFile(c, filename, seed, seeded ? `Upload local data to ${filename}` : `Initialize ${filename}`, null);
      if (c !== conn) throw new GitHubError('Connection changed while loading', { kind: 'stale' });
      c.shas[filename] = sha;
      persist(group, {
        ...seed, dirty: false, baseSha: sha, revision: current?.revision ?? 0, pendingMessages: [], connectionKey: c.key
      });
      notify();
      return { source: 'github', members: seed.members, expenses: seed.expenses, seeded };
    }

    if (remote.error) {
      // Do NOT advance the tracked SHA for malformed remote data.
      throw new GitHubError(`GitHub copy of ${filename} is invalid: ${remote.error}`, { kind: 'invalidData' });
    }

    if (
      usableLocal &&
      usableLocal.dirty &&
      isLocalOrigin(usableLocal.connectionKey) &&
      !isEmptySnapshot(usableLocal) &&
      !snapshotsEqual(usableLocal, remote.snapshot)
    ) {
      // Offline/local-mode edits meet existing remote data: upload or ask.
      c.shas[filename] = remote.sha;
      const entry = getEntry(c, group);
      entry.snapshot = { members: usableLocal.members, expenses: usableLocal.expenses };
      entry.revision = usableLocal.revision;
      entry.messages = ['Upload local changes'];
      persist(group, {
        ...entry.snapshot, dirty: true, baseSha: remote.sha, revision: entry.revision,
        pendingMessages: entry.messages.slice(), connectionKey: c.key
      });
      if (isEmptySnapshot(remote.snapshot)) {
        entry.state = 'pending';
        schedule(c, entry, SYNC_DELAY);
      } else {
        entry.state = 'conflict';
        entry.conflict = { remoteExists: true, remote: remote.snapshot, remoteSha: remote.sha, error: null };
      }
      notify();
      return { source: 'pending', members: entry.snapshot.members, expenses: entry.snapshot.expenses };
    }

    c.shas[filename] = remote.sha;
    persist(group, {
      ...remote.snapshot, dirty: false, baseSha: remote.sha, revision: current?.revision ?? 0,
      pendingMessages: [], connectionKey: c.key
    });
    notify();
    return { source: 'github', members: remote.snapshot.members, expenses: remote.snapshot.expenses };
  }

  /**
   * Load a group's data. Pending/dirty local snapshots win over remote GETs so
   * reloads never clobber unsynced edits. Concurrent loads are de-duplicated.
   */
  async function loadGroupData(group, { isCurrent = () => true } = {}) {
    const c = conn;
    const live = () => c === conn && isCurrent();
    const { record, error: recordError } = readGroupRecord(storage(), group);

    if (!isConnected(c)) {
      if (recordError) throw new GitHubError(recordError, { kind: 'invalidData' });
      if (record?.legacy && live()) persist(group, record);
      return { source: 'local', members: record?.members || [], expenses: record?.expenses || [], stale: !live() };
    }

    const pending = getPendingSnapshot(group);
    if (pending) {
      return { source: 'pending', members: pending.members, expenses: pending.expenses, stale: !live() };
    }

    if (record && record.dirty && record.connectionKey === c.key) {
      if (live()) restorePending(c, group, record);
      return { source: 'pending', members: record.members, expenses: record.expenses, stale: !live() };
    }

    let promise = c.loads.get(group);
    if (!promise) {
      promise = fetchAndReconcile(c, group).finally(() => {
        if (c.loads.get(group) === promise) c.loads.delete(group);
      });
      c.loads.set(group, promise);
    }
    const result = await promise;
    return { ...result, stale: !live() };
  }

  function readLocalSnapshot(group) {
    const { record, error } = readGroupRecord(storage(), group);
    if (error) return { error };
    return { members: record?.members || [], expenses: record?.expenses || [] };
  }

  async function resolveConflict(group, choice) {
    const c = conn;
    const entry = c.pending.get(group);
    if (!entry || entry.state !== 'conflict') throw new Error('There is no conflict to resolve for this group');
    if (!entry.conflict || (!entry.conflict.remote && !entry.conflict.error && entry.conflict.remoteExists)) {
      await loadConflictDetails(c, entry);
      if (c !== conn) throw new GitHubError('Connection changed', { kind: 'stale' });
    }
    const { remote, remoteSha, remoteExists, error } = entry.conflict || {};
    const filename = getDataFilename(group);
    const remoteUsable = remoteExists && remote && !error;

    if ((choice === 'remote' || choice === 'merge') && !remoteUsable) {
      throw new Error(remoteExists
        ? `The GitHub copy cannot be used (${error || 'unavailable'}). Choose Keep Local.`
        : 'The GitHub copy no longer exists. Choose Keep Local.');
    }

    const record = readGroupRecord(storage(), group).record;

    if (choice === 'remote') {
      clearEntryTimer(entry);
      c.pending.delete(group);
      c.shas[filename] = remoteSha;
      persist(group, {
        ...remote, dirty: false, baseSha: remoteSha, revision: nextRevision(c, group, record),
        pendingMessages: [], connectionKey: c.key
      });
      notify();
      return { members: remote.members, expenses: remote.expenses };
    }

    if (choice !== 'local' && choice !== 'merge') throw new Error(`Unknown conflict choice: ${choice}`);

    const next = choice === 'merge' ? mergeSnapshots(entry.snapshot, remote) : entry.snapshot;
    if (choice === 'merge') {
      const check = validateSnapshot(next);
      if (!check.ok) throw new Error(`Merged data is invalid: ${check.errors.join('; ')}`);
    }

    if (remoteSha) c.shas[filename] = remoteSha;
    else delete c.shas[filename];

    entry.revision = nextRevision(c, group, record);
    entry.snapshot = next;
    entry.messages.push(choice === 'merge' ? 'Merge local and GitHub changes' : 'Resolve conflict: keep local changes');
    entry.state = 'pending';
    entry.conflict = null;
    entry.retries = 0;
    persist(group, {
      ...next, dirty: true, baseSha: remoteSha || null, revision: entry.revision,
      pendingMessages: entry.messages.slice(), connectionKey: c.key
    });
    await performSync(c, group);
    return { members: next.members, expenses: next.expenses };
  }

  // -- groups ---------------------------------------------------------------

  async function fetchGroups(c) {
    const file = await getFile(c, GROUPS_FILE);
    if (!file.exists) return { exists: false };
    if (!file.decoded.ok) throw new GitHubError(`groups.json is invalid: ${file.decoded.error}`, { kind: 'invalidData' });
    const parsed = safeJsonParse(file.decoded.text);
    const result = parsed.ok ? validateGroups(parsed.value) : { ok: false, error: parsed.error };
    if (!result.ok) throw new GitHubError(`groups.json is invalid: ${result.error}`, { kind: 'invalidData' });
    return { exists: true, sha: file.sha, groups: result.groups };
  }

  async function loadGroupsFromGitHub(c) {
    const remote = await fetchGroups(c);
    if (c !== conn) return groups;
    if (!remote.exists) {
      // Empty repo: migrate this device's group list instead of wiping it.
      const seed = readLocalGroups();
      const sha = await putFile(c, GROUPS_FILE, seed, 'Initialize groups', null);
      if (c !== conn) return groups;
      c.groupsSha = sha;
      setGroupsLocal(seed);
    } else {
      c.groupsSha = remote.sha;
      setGroupsLocal(remote.groups);
    }
    groupsReady = true;
    groupsError = null;
    notify();
    retryPendingFileDeletes(c).catch(error => console.error('Deferred group cleanup failed:', error));
    return groups;
  }

  async function loadGroups({ strict = false } = {}) {
    const c = conn;
    if (!isConnected(c)) {
      groups = readLocalGroups();
      groupsReady = true;
      groupsError = null;
      notify();
      return groups;
    }
    if (!c.groupsLoad) {
      c.groupsLoad = loadGroupsFromGitHub(c).finally(() => { c.groupsLoad = null; });
    }
    try {
      return await c.groupsLoad;
    } catch (error) {
      if (c !== conn) return groups;
      if (strict) throw error;
      console.error('Failed to load groups:', error);
      groups = readLocalGroups();
      groupsReady = true;
      groupsError = `Could not load groups from GitHub: ${error.message}`;
      notify();
      return groups;
    }
  }

  // Apply an updater to the latest groups list; on a groups.json conflict,
  // reload the remote list + SHA and re-apply once so the SHA never wedges.
  async function saveGroups(c, updater, message) {
    if (!isConnected(c)) {
      const next = updater(groups);
      if (next) setGroupsLocal(next);
      return groups;
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const next = updater(groups);
      if (!next) return groups;
      try {
        const sha = await putFile(c, GROUPS_FILE, next, message, c.groupsSha);
        if (c !== conn) throw new GitHubError('Connection changed', { kind: 'stale' });
        c.groupsSha = sha;
        setGroupsLocal(next);
        notify();
        return groups;
      } catch (error) {
        if (error.kind !== 'conflict') throw error;
        const remote = await fetchGroups(c);
        if (c !== conn) throw new GitHubError('Connection changed', { kind: 'stale' });
        c.groupsSha = remote.exists ? remote.sha : null;
        if (remote.exists) setGroupsLocal(remote.groups);
        notify();
        if (attempt === 1) {
          throw new GitHubError('Groups changed on another device. The latest list was reloaded — please try again.', { kind: 'conflict' });
        }
      }
    }
    return groups;
  }

  function runGroupOp(fn) {
    groupOpBusy += 1;
    notify();
    const run = opChain.then(fn).finally(() => {
      groupOpBusy -= 1;
      notify();
    });
    opChain = run.catch(() => {});
    return run;
  }

  function readPendingDeletes() {
    try {
      const parsed = safeJsonParse(storage().getItem(PENDING_DELETES_KEY) || '[]');
      return parsed.ok && Array.isArray(parsed.value)
        ? parsed.value.filter(d => d && typeof d.group === 'string' && typeof d.connectionKey === 'string')
        : [];
    } catch {
      return [];
    }
  }

  function writePendingDeletes(list) {
    try {
      storage().setItem(PENDING_DELETES_KEY, JSON.stringify(list));
    } catch {
      // Best-effort bookkeeping.
    }
  }

  function addPendingDelete(key, group) {
    const list = readPendingDeletes().filter(d => !(d.connectionKey === key && d.group === group));
    writePendingDeletes([...list, { connectionKey: key, group }]);
  }

  function removePendingDelete(key, group) {
    writePendingDeletes(readPendingDeletes().filter(d => !(d.connectionKey === key && d.group === group)));
  }

  // Idempotent: 404 means already gone.
  async function deleteDataFile(c, group) {
    const filename = getDataFilename(group);
    const { token, repo, branch } = c.config;
    for (let attempt = 0; attempt < 2; attempt++) {
      const file = await getFile(c, filename);
      if (!file.exists) {
        delete c.shas[filename];
        return;
      }
      const response = await fetchWithTimeout(contentsUrl(repo, filename), {
        method: 'DELETE',
        headers: authHeaders(token, true),
        body: JSON.stringify({ message: `Delete group: ${group}`, sha: file.sha, branch })
      });
      if (response.ok || response.status === 404) {
        delete c.shas[filename];
        return;
      }
      const error = await toGitHubError(response, `Failed to delete ${filename}`);
      if (error.kind !== 'conflict' || attempt === 1) throw error;
    }
  }

  async function retryPendingFileDeletes(c) {
    for (const item of readPendingDeletes()) {
      if (c !== conn) return;
      if (item.connectionKey !== c.key || groups.includes(item.group)) continue;
      await deleteDataFile(c, item.group);
      removePendingDelete(c.key, item.group);
    }
  }

  function createGroup(rawName) {
    return runGroupOp(async () => {
      const c = conn;
      const name = String(rawName || '').trim();
      const check = validateGroups([name]);
      if (!name || !check.ok) throw new Error(check.error || 'Please enter a group name');
      const filename = getDataFilename(name);
      await saveGroups(c, current => {
        if (current.some(g => g.toLowerCase() === name.toLowerCase() || getDataFilename(g) === filename)) {
          throw new Error('A group with this name already exists');
        }
        return [...current, name];
      }, `Create group: ${name}`);
      removePendingDelete(c.key, name);
      return groups;
    });
  }

  function deleteGroup(name) {
    return runGroupOp(async () => {
      if (name === 'default') throw new Error('Cannot delete the default group');
      const c = conn;
      const entry = c.pending.get(name) || null;
      const priorState = entry?.state;

      // Pause writes for this group (without discarding them) until groups.json is updated.
      if (entry) {
        clearEntryTimer(entry);
        entry.state = 'blocked';
        notify();
        if (entry.inFlight) await entry.inFlight;
        clearEntryTimer(entry);
        entry.state = 'blocked';
      }

      const resume = () => {
        if (!entry || c.pending.get(name) !== entry) return;
        if (entry.conflict && priorState === 'conflict') entry.state = 'conflict';
        else if (priorState === 'error') entry.state = 'error';
        else entry.state = entry.messages.length ? 'pending' : 'idle';
        if (entry.state === 'pending' && c === conn) schedule(c, entry, SYNC_DELAY);
        notify();
      };

      try {
        await saveGroups(c, current => (current.includes(name) ? current.filter(g => g !== name) : null), `Delete group: ${name}`);
      } catch (error) {
        resume();
        throw error;
      }

      // groups.json no longer lists the group; now drop its pending edits and data.
      if (entry) {
        clearEntryTimer(entry);
        c.pending.delete(name);
      }
      removeGroupRecord(storage(), name);
      notify();

      if (isConnected(c)) {
        addPendingDelete(c.key, name);
        try {
          await deleteDataFile(c, name);
          removePendingDelete(c.key, name);
        } catch (error) {
          throw new GitHubError(
            `"${name}" was removed from your groups, but its data file could not be deleted (${error.message}). Cleanup will be retried automatically.`,
            { kind: error.kind, partial: true }
          );
        }
      }
      return groups;
    });
  }

  // -- connection -------------------------------------------------------------

  function setConnection(config) {
    const normalized = normalizeConfig(config);
    const key = connectionKeyFor(normalized);
    if (key === conn.key) {
      // Same destination (e.g. rotated token): keep queued state and SHAs.
      conn.config = normalized;
      notify();
      return;
    }
    conn.pending.forEach(entry => clearEntryTimer(entry));
    conn = newConnection(normalized, conn.epoch + 1);
    clearSyncedFlash();
    groupsError = null;
    if (isConnected(conn)) {
      groupsReady = false;
    } else {
      groups = readLocalGroups();
      groupsReady = true;
    }
    notify();
  }

  function hasUnsyncedChanges({ includeStored = true } = {}) {
    const inMemory = Array.from(conn.pending.values()).some(
      e => e.messages.length > 0 || e.inFlight || e.state === 'conflict' || e.state === 'blocked'
    );
    if (inMemory || !includeStored || !isConnected()) return inMemory;
    try {
      const store = storage();
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (!k || !k.startsWith('splitter_v2_')) continue;
        const { record } = readGroupRecord(store, k.slice('splitter_v2_'.length));
        if (record && record.dirty && record.connectionKey === conn.key) return true;
      }
    } catch {
      return inMemory;
    }
    return false;
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function getSnapshot() {
    if (!snapshot) snapshot = buildSnapshot();
    return snapshot;
  }

  return {
    subscribe,
    getSnapshot,
    getConnectionKey: () => conn.key,
    getConfig: () => conn.config,
    isConnected: () => isConnected(),
    setConnection,
    loadGroups,
    createGroup,
    deleteGroup,
    loadGroupData,
    readLocalSnapshot,
    queueSync,
    flushPendingSync,
    getPendingSnapshot,
    resolveConflict,
    hasUnsyncedChanges,
    // test/debug helpers
    _debug: () => ({ conn, groups })
  };
}

// ---------------------------------------------------------------------------
// React hook
// ---------------------------------------------------------------------------

function readStoredConfig() {
  try {
    return {
      token: localStorage.getItem('github_token') || '',
      repo: localStorage.getItem('github_repo') || '',
      branch: localStorage.getItem('github_branch') || 'main'
    };
  } catch {
    return { token: '', repo: '', branch: 'main' };
  }
}

export function useGitHubSync() {
  const engineRef = useRef(null);
  if (!engineRef.current) {
    engineRef.current = createSyncEngine({ config: readStoredConfig() });
  }
  const engine = engineRef.current;
  const [state, setState] = useState(() => engine.getSnapshot());

  useEffect(() => {
    const unsubscribe = engine.subscribe(setState);
    setState(engine.getSnapshot());
    if (!engine.getSnapshot().groupsReady || engine.isConnected()) {
      engine.loadGroups();
    }

    const handleBeforeUnload = (event) => {
      if (engine.hasUnsyncedChanges({ includeStored: false })) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      unsubscribe();
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [engine]);

  // Persist credentials only after the caller has validated the connection.
  const saveGitHubConfig = (config) => {
    const normalized = normalizeConfig(config);
    try {
      if (normalized.token && normalized.repo) {
        localStorage.setItem('github_token', normalized.token);
        localStorage.setItem('github_repo', normalized.repo);
        localStorage.setItem('github_branch', normalized.branch);
      } else {
        localStorage.removeItem('github_token');
        localStorage.removeItem('github_repo');
        localStorage.removeItem('github_branch');
      }
    } catch (error) {
      throw new Error(`Could not save settings on this device: ${error.message}`);
    }
    engine.setConnection(normalized);
  };

  const disconnect = () => saveGitHubConfig({ token: '', repo: '', branch: 'main' });

  return {
    engine,
    githubConfig: state.config,
    connectionKey: state.connectionKey,
    isConnected: state.isConnected,
    groups: state.groups,
    groupsReady: state.groupsReady,
    groupsError: state.groupsError,
    storageError: state.storageError,
    groupOpBusy: state.groupOpBusy,
    syncStatus: state.status,
    conflicts: state.conflicts,
    syncErrors: state.errors,
    validateConnection: validateGitHubConnection,
    saveGitHubConfig,
    disconnect,
    loadGroups: engine.loadGroups,
    createGroup: engine.createGroup,
    deleteGroup: engine.deleteGroup,
    queueSync: engine.queueSync,
    flushPendingSync: engine.flushPendingSync,
    getPendingSnapshot: engine.getPendingSnapshot,
    resolveConflict: engine.resolveConflict,
    hasUnsyncedChanges: engine.hasUnsyncedChanges
  };
}
