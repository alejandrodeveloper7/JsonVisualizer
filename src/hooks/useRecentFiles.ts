import { useCallback } from 'react';
import { useStoredState } from './useStoredState';

const MAX_RECENT = 8;

/** Most recently opened paths, newest first. */
export function useRecentFiles() {
  const [recent, setRecent] = useStoredState<string[]>('recent', () => []);
  const add = useCallback((p: string) => setRecent(r => [p, ...r.filter(x => x !== p)].slice(0, MAX_RECENT)), [setRecent]);
  const remove = useCallback((p: string) => setRecent(r => r.filter(x => x !== p)), [setRecent]);
  return { recent, add, remove };
}
