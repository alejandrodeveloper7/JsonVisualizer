import { useCallback, useRef, useState } from 'react';
import { store } from '../lib/host';

/**
 * useState that persists in `store` under `key` (prefixed "jv."). `init` runs only when nothing is stored.
 * The value is written when it is set, not in an effect or an updater, so it is kept even if the
 * component unmounts in the same render (E-013).
 */
export function useStoredState<T>(key: string, init: () => T) {
  const [v, setV] = useState<T>(() => store.get<T | undefined>(key, undefined) ?? init());
  const cur = useRef(v);
  const set = useCallback((u: T | ((prev: T) => T)) => {
    const n = typeof u === 'function' ? (u as (p: T) => T)(cur.current) : u;
    cur.current = n;
    store.set(key, n);
    setV(n);
  }, [key]);
  return [v, set] as const;
}
