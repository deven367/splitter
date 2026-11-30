import { useState, useEffect, useRef } from 'react';

export function useAppState(currentGroup, githubSync) {
  const [members, setMembers] = useState([]);
  const [expenses, setExpenses] = useState([]);

  const activeGroupRef = useRef(currentGroup);
  activeGroupRef.current = currentGroup;

  const loadRequestIdRef = useRef(0);

  // Load data from GitHub (when configured) or group-scoped localStorage
  const loadData = async ({ group = activeGroupRef.current, configOverride, strict = false } = {}) => {
    const requestId = ++loadRequestIdRef.current;
    const config = configOverride || githubSync.githubConfig;
    const isLatestForActiveGroup = () => (
      requestId === loadRequestIdRef.current && group === activeGroupRef.current
    );

    if (config.token && config.repo) {
      try {
        const data = await githubSync.loadFromGitHub(group, configOverride);
        const stale = !isLatestForActiveGroup();
        if (!stale) {
          setMembers(data.members);
          setExpenses(data.expenses);
        }
        return { source: 'github', members: data.members, expenses: data.expenses, stale };
      } catch (error) {
        if (strict) {
          throw error;
        }
        console.error('GitHub load failed, using localStorage:', error);
      }
    }

    const storageKey = `splitter_${group}`;
    const savedMembers = localStorage.getItem(`${storageKey}_members`);
    const savedExpenses = localStorage.getItem(`${storageKey}_expenses`);
    const parsedMembers = savedMembers ? JSON.parse(savedMembers) : [];
    const parsedExpenses = savedExpenses ? JSON.parse(savedExpenses) : [];

    const stale = !isLatestForActiveGroup();
    if (!stale) {
      setMembers(parsedMembers);
      setExpenses(parsedExpenses);
    }

    return { source: 'local', members: parsedMembers, expenses: parsedExpenses, stale };
  };

  // Clear all data for the active group
  const clearAllData = () => {
    const group = activeGroupRef.current;
    setMembers([]);
    setExpenses([]);
    const storageKey = `splitter_${group}`;
    localStorage.removeItem(`${storageKey}_members`);
    localStorage.removeItem(`${storageKey}_expenses`);
    githubSync.queueSync([], [], 'Clear all data', group);
  };

  useEffect(() => {
    loadData({ group: currentGroup });
  }, [currentGroup]);

  return {
    members,
    setMembers,
    expenses,
    setExpenses,
    loadData,
    clearAllData
  };
}
