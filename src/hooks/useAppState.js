import { useState, useEffect, useRef } from 'react';

/**
 * Load one group's snapshot through the sync engine. Strict mode (manual Sync /
 * connect) flushes pending edits first and propagates every failure; normal
 * mode falls back to this device's validated record and reports why.
 *
 * kind: 'ok' | 'fallback' (local copy, with error) | 'blocked' (nothing safe to
 * show; editing must stay disabled) | 'stale' (superseded request).
 */
export async function loadGroupWithFallback(engine, group, { strict = false, isCurrent = () => true } = {}) {
  try {
    if (strict) await engine.flushPendingSync(group);
    const result = await engine.loadGroupData(group, { isCurrent });
    return {
      kind: 'ok',
      source: result.source,
      members: result.members,
      expenses: result.expenses,
      stale: !isCurrent()
    };
  } catch (error) {
    if (strict) throw error;
    if (!isCurrent()) return { kind: 'stale', stale: true, error: error.message };
    const local = engine.readLocalSnapshot(group);
    if (local.error) {
      return { kind: 'blocked', stale: false, error: `${error.message}. ${local.error}` };
    }
    return {
      kind: 'fallback',
      source: 'local',
      members: local.members,
      expenses: local.expenses,
      stale: false,
      error: engine.isConnected()
        ? `Couldn't load from GitHub (${error.message}). Showing the copy saved on this device.`
        : error.message
    };
  }
}

/**
 * Mutations are only safe once the active group's data for the active
 * connection has finished loading.
 */
export function isGroupEditable({ isLoading, loadedGroup, loadedConnectionKey, currentGroup, connectionKey }) {
  return !isLoading && loadedGroup === currentGroup && loadedConnectionKey === connectionKey;
}

const EMPTY = { members: [], expenses: [], loadedGroup: null, loadedConnectionKey: null };

export function useAppState(currentGroup, githubSync) {
  const { engine, connectionKey, groupsReady, groups } = githubSync;
  const [data, setData] = useState(EMPTY);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const activeRef = useRef({ group: currentGroup, connectionKey });
  activeRef.current = { group: currentGroup, connectionKey };
  const requestIdRef = useRef(0);

  const groupListed = Array.isArray(groups) && groups.includes(currentGroup);

  const loadData = async ({ group = activeRef.current.group, strict = false } = {}) => {
    const requestId = ++requestIdRef.current;
    const key = engine.getConnectionKey();
    const isCurrent = () => (
      requestId === requestIdRef.current &&
      group === activeRef.current.group &&
      key === engine.getConnectionKey()
    );

    setIsLoading(true);
    let result;
    try {
      result = await loadGroupWithFallback(engine, group, { strict, isCurrent });
    } catch (error) {
      if (isCurrent()) setIsLoading(false);
      throw error;
    }

    if (!result.stale && isCurrent()) {
      if (result.kind === 'blocked') {
        setData({ ...EMPTY });
        setLoadError(`${result.error} Editing is disabled until this group loads.`);
      } else {
        setData({
          members: result.members,
          expenses: result.expenses,
          loadedGroup: group,
          loadedConnectionKey: key
        });
        setLoadError(result.kind === 'fallback' ? result.error : null);
      }
      setIsLoading(false);
    }
    return { ...result, stale: result.stale || !isCurrent() };
  };

  const isGroupLoading = !isGroupEditable({
    isLoading,
    loadedGroup: data.loadedGroup,
    loadedConnectionKey: data.loadedConnectionKey,
    currentGroup,
    connectionKey
  });

  /**
   * Apply one complete next snapshot to React state and the sync queue.
   * Refuses while the active group is loading so edits can't cross groups.
   */
  const commit = (newMembers, newExpenses, message) => {
    if (isGroupLoading) return { ok: false, error: 'This group is still loading' };
    const group = activeRef.current.group;
    setData(prev => ({ ...prev, members: newMembers, expenses: newExpenses }));
    return githubSync.queueSync(newMembers, newExpenses, message, group);
  };

  const resolveConflict = async (group, choice) => {
    const snapshot = await engine.resolveConflict(group, choice);
    const latest = engine.getPendingSnapshot(group) || snapshot;
    if (group === activeRef.current.group) {
      setData(prev => (prev.loadedGroup === group
        ? { ...prev, members: latest.members, expenses: latest.expenses }
        : prev));
    }
    return latest;
  };

  const clearAllData = () => commit([], [], 'Clear all data');

  useEffect(() => {
    if (!groupsReady || !groupListed) {
      // Wait for the group list (App falls back to 'default' for unlisted groups).
      requestIdRef.current += 1;
      setIsLoading(true);
      return;
    }
    loadData({ group: currentGroup }).catch(error => console.error('Group load failed:', error));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentGroup, connectionKey, groupsReady, groupListed]);

  return {
    members: data.members,
    expenses: data.expenses,
    loadedGroup: data.loadedGroup,
    loadedConnectionKey: data.loadedConnectionKey,
    isLoading,
    isGroupLoading,
    loadError,
    loadData,
    commit,
    resolveConflict,
    clearAllData
  };
}
