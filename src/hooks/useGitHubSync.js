import { useState, useEffect, useRef } from 'react';
import { utf8ToBase64, base64ToUtf8, getDataFilename } from '../utils/helpers';

const SYNC_DELAY = 3000;

async function parseGitHubError(response, fallbackMessage) {
  try {
    const body = await response.json();
    if (body && body.message) return body.message;
  } catch {
    // Ignore JSON parse failures on non-JSON error responses.
  }
  return `${fallbackMessage} (HTTP ${response.status})`;
}

export function useGitHubSync(currentGroup) {
  const [githubConfig, setGithubConfig] = useState(() => ({
    token: localStorage.getItem('github_token') || '',
    repo: localStorage.getItem('github_repo') || '',
    branch: localStorage.getItem('github_branch') || 'main'
  }));

  const [syncStatus, setSyncStatus] = useState('local');
  const [groups, setGroups] = useState(['default']);

  const githubConfigRef = useRef(githubConfig);
  githubConfigRef.current = githubConfig;

  const groupsShaRef = useRef(null);
  const shasByFilenameRef = useRef({});
  const pendingByGroupRef = useRef(new Map());
  const syncedResetTimerRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    const handleBeforeUnload = (event) => {
      const hasPending = Array.from(pendingByGroupRef.current.values()).some(
        entry => entry.messages.length > 0 || entry.isSyncing
      );
      if (hasPending) {
        event.preventDefault();
        event.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      isMountedRef.current = false;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      pendingByGroupRef.current.forEach(entry => {
        if (entry.timerId) clearTimeout(entry.timerId);
      });
      if (syncedResetTimerRef.current) {
        clearTimeout(syncedResetTimerRef.current);
      }
    };
  }, []);

  const setSafeSyncStatus = (status) => {
    if (isMountedRef.current) {
      setSyncStatus(status);
    }
  };

  // Save GitHub config (synchronously updates ref so immediate calls use the new config)
  const saveGitHubConfig = (config) => {
    githubConfigRef.current = config;
    setGithubConfig(config);
    localStorage.setItem('github_token', config.token);
    localStorage.setItem('github_repo', config.repo);
    localStorage.setItem('github_branch', config.branch);
  };

  // Load groups from GitHub
  const loadGroups = async (configOverride, { strict = false } = {}) => {
    const { token, repo, branch } = configOverride || githubConfigRef.current;

    if (!token || !repo) {
      const savedGroups = localStorage.getItem('splitter_groups');
      const parsed = savedGroups ? JSON.parse(savedGroups) : ['default'];
      if (savedGroups) setGroups(parsed);
      return parsed;
    }

    try {
      const response = await fetch(
        `https://api.github.com/repos/${repo}/contents/groups.json?ref=${branch}`,
        {
          headers: {
            'Authorization': `Bearer ${token}`,
            'Accept': 'application/vnd.github.v3+json'
          }
        }
      );

      if (response.status === 404) {
        setGroups(['default']);
        await saveGroupsToGitHub(['default'], configOverride);
        return ['default'];
      }

      if (!response.ok) {
        throw new Error(await parseGitHubError(response, 'Failed to load groups'));
      }

      const data = await response.json();
      groupsShaRef.current = data.sha;
      const loadedGroups = JSON.parse(base64ToUtf8(data.content));
      setGroups(loadedGroups);
      localStorage.setItem('splitter_groups', JSON.stringify(loadedGroups));
      return loadedGroups;
    } catch (error) {
      if (strict) {
        throw error;
      }
      console.error('Failed to load groups:', error);
      const savedGroups = localStorage.getItem('splitter_groups');
      const parsed = savedGroups ? JSON.parse(savedGroups) : ['default'];
      if (savedGroups) setGroups(parsed);
      return parsed;
    }
  };

  // Save groups to GitHub
  const saveGroupsToGitHub = async (updatedGroups, configOverride) => {
    const { token, repo, branch } = configOverride || githubConfigRef.current;

    if (!token || !repo) {
      localStorage.setItem('splitter_groups', JSON.stringify(updatedGroups));
      return;
    }

    const content = utf8ToBase64(JSON.stringify(updatedGroups, null, 2));

    const body = {
      message: 'Update groups',
      content,
      branch
    };

    if (groupsShaRef.current) body.sha = groupsShaRef.current;

    const response = await fetch(
      `https://api.github.com/repos/${repo}/contents/groups.json`,
      {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github.v3+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      }
    );

    if (!response.ok) {
      throw new Error(await parseGitHubError(response, 'Failed to save groups'));
    }

    const result = await response.json();
    groupsShaRef.current = result.content.sha;
    localStorage.setItem('splitter_groups', JSON.stringify(updatedGroups));
  };

  // Commit data to GitHub for an explicit group
  const commitToGitHub = async (data, message, { group = currentGroup, configOverride } = {}) => {
    const { token, repo, branch } = configOverride || githubConfigRef.current;
    const filename = getDataFilename(group);
    const storageKey = `splitter_${group}`;

    if (!token || !repo) {
      localStorage.setItem(`${storageKey}_members`, JSON.stringify(data.members));
      localStorage.setItem(`${storageKey}_expenses`, JSON.stringify(data.expenses));
      return;
    }

    const content = utf8ToBase64(JSON.stringify(data, null, 2));

    const body = {
      message,
      content,
      branch
    };

    const existingSha = shasByFilenameRef.current[filename];
    if (existingSha) {
      body.sha = existingSha;
    }

    const response = await fetch(
      `https://api.github.com/repos/${repo}/contents/${filename}`,
      {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github.v3+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      }
    );

    if (!response.ok) {
      throw new Error(await parseGitHubError(response, 'Failed to save to GitHub'));
    }

    const result = await response.json();
    shasByFilenameRef.current[filename] = result.content.sha;

    localStorage.setItem(`${storageKey}_members`, JSON.stringify(data.members));
    localStorage.setItem(`${storageKey}_expenses`, JSON.stringify(data.expenses));
  };

  // Load data from GitHub for an explicit group
  const loadFromGitHub = async (group = currentGroup, configOverride) => {
    const { token, repo, branch } = configOverride || githubConfigRef.current;
    const filename = getDataFilename(group);

    const response = await fetch(
      `https://api.github.com/repos/${repo}/contents/${filename}?ref=${branch}`,
      {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github.v3+json'
        }
      }
    );

    if (response.status === 404) {
      delete shasByFilenameRef.current[filename];
      await commitToGitHub(
        { members: [], expenses: [] },
        `Initialize ${filename}`,
        { group, configOverride }
      );
      return { members: [], expenses: [] };
    }

    if (!response.ok) {
      throw new Error(await parseGitHubError(response, 'Failed to connect to GitHub'));
    }

    const data = await response.json();
    shasByFilenameRef.current[filename] = data.sha;

    const content = JSON.parse(base64ToUtf8(data.content));
    const members = Array.isArray(content.members) ? content.members : [];
    const expenses = Array.isArray(content.expenses) ? content.expenses : [];
    const storageKey = `splitter_${group}`;
    localStorage.setItem(`${storageKey}_members`, JSON.stringify(members));
    localStorage.setItem(`${storageKey}_expenses`, JSON.stringify(expenses));

    return { members, expenses };
  };

  // Perform sync for a specific group using its latest complete snapshot
  const performSync = async (group) => {
    const entry = pendingByGroupRef.current.get(group);
    if (!entry || entry.isSyncing || entry.messages.length === 0) return;

    const { token, repo } = githubConfigRef.current;
    if (!token || !repo) {
      entry.messages = [];
      setSafeSyncStatus('local');
      return;
    }

    entry.isSyncing = true;
    setSafeSyncStatus('syncing');

    const messages = entry.messages.slice();
    entry.messages = [];
    const snapshot = entry.snapshot;

    const commitMessage = messages.length === 1
      ? messages[0]
      : `Batch update (${messages.length} changes):\n- ${messages.join('\n- ')}`;

    try {
      await commitToGitHub(snapshot, commitMessage, { group });
      setSafeSyncStatus('synced');
      if (syncedResetTimerRef.current) clearTimeout(syncedResetTimerRef.current);
      syncedResetTimerRef.current = setTimeout(() => setSafeSyncStatus('local'), 2000);
    } catch (error) {
      console.error('Sync failed:', error);
      setSafeSyncStatus('error');
      if (pendingByGroupRef.current.get(group) === entry) {
        entry.messages = [...messages, ...entry.messages];
      }
    }

    entry.isSyncing = false;

    if (
      pendingByGroupRef.current.get(group) === entry &&
      entry.messages.length > 0 &&
      isMountedRef.current
    ) {
      if (entry.timerId) clearTimeout(entry.timerId);
      entry.timerId = setTimeout(() => performSync(group), SYNC_DELAY);
    }
  };

  // Return any unsynced local snapshot for a group so reloads don't clobber pending edits
  const getPendingSnapshot = (group = currentGroup) => {
    const entry = pendingByGroupRef.current.get(group);
    if (!entry) return null;
    if (entry.messages.length > 0 || entry.isSyncing) {
      return entry.snapshot;
    }
    return null;
  };

  // Immediately flush a group's pending debounced sync (e.g., before manual pull)
  const flushPendingSync = async (group = currentGroup) => {
    const entry = pendingByGroupRef.current.get(group);
    if (!entry) return;
    if (entry.timerId) {
      clearTimeout(entry.timerId);
      entry.timerId = null;
    }
    if (entry.messages.length > 0 && !entry.isSyncing) {
      await performSync(group);
    }
  };

  // Cancel any pending debounced sync for a deleted group so it cannot be recreated
  const cancelPendingSync = (group) => {
    const entry = pendingByGroupRef.current.get(group);
    if (!entry) return;
    if (entry.timerId) {
      clearTimeout(entry.timerId);
    }
    entry.messages = [];
    pendingByGroupRef.current.delete(group);
  };

  // Queue sync operation with the latest complete snapshot for the target group
  const queueSync = (members, expenses, message, group = currentGroup) => {
    const storageKey = `splitter_${group}`;
    localStorage.setItem(`${storageKey}_members`, JSON.stringify(members));
    localStorage.setItem(`${storageKey}_expenses`, JSON.stringify(expenses));

    let entry = pendingByGroupRef.current.get(group);
    if (!entry) {
      entry = { snapshot: { members, expenses }, messages: [], timerId: null, isSyncing: false };
      pendingByGroupRef.current.set(group, entry);
    } else {
      entry.snapshot = { members, expenses };
    }

    entry.messages.push(message);
    setSafeSyncStatus('pending');

    if (entry.timerId) {
      clearTimeout(entry.timerId);
    }

    entry.timerId = setTimeout(() => {
      entry.timerId = null;
      performSync(group);
    }, SYNC_DELAY);
  };

  // Delete group data file (404 is idempotent; other failures throw)
  const deleteGroupDataFile = async (groupName) => {
    cancelPendingSync(groupName);
    const { token, repo, branch } = githubConfigRef.current;

    if (!token || !repo) return;

    const filename = getDataFilename(groupName);

    const getResponse = await fetch(
      `https://api.github.com/repos/${repo}/contents/${filename}?ref=${branch}`,
      {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github.v3+json'
        }
      }
    );

    if (getResponse.status === 404) {
      delete shasByFilenameRef.current[filename];
      return;
    }

    if (!getResponse.ok) {
      throw new Error(await parseGitHubError(getResponse, 'Failed to locate group file on GitHub'));
    }

    const data = await getResponse.json();

    const deleteResponse = await fetch(
      `https://api.github.com/repos/${repo}/contents/${filename}`,
      {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github.v3+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          message: `Delete group: ${groupName}`,
          sha: data.sha,
          branch
        })
      }
    );

    if (deleteResponse.status === 404) {
      delete shasByFilenameRef.current[filename];
      return;
    }

    if (!deleteResponse.ok) {
      throw new Error(await parseGitHubError(deleteResponse, 'Failed to delete group file from GitHub'));
    }

    delete shasByFilenameRef.current[filename];
  };

  useEffect(() => {
    loadGroups();
  }, []);

  return {
    githubConfig,
    saveGitHubConfig,
    groups,
    setGroups,
    syncStatus,
    loadGroups,
    saveGroupsToGitHub,
    loadFromGitHub,
    commitToGitHub,
    queueSync,
    getPendingSnapshot,
    flushPendingSync,
    cancelPendingSync,
    deleteGroupDataFile
  };
}
