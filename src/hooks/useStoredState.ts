import { useEffect, useState } from 'react';
import { store } from '../lib/host';

/** useState that persists in `store` under `key` (prefixed "jv."). `init` runs only when nothing is stored. */
export function useStoredState<T>(key: string, init: () => T) {
  const [v, setV] = useState<T>(() => store.get<T | undefined>(key, undefined) ?? init());
  useEffect(() => { store.set(key, v); }, [key, v]);
  return [v, setV] as const;
}
