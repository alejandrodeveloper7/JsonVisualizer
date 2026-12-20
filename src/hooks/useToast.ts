import { useCallback, useRef, useState } from 'react';
import { copyText } from '../lib/host';
import { ellipsis } from '../lib/format';

const TOAST_MS = 2600;

/** One transient message at a time. */
export function useToast() {
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number>();
  const show = useCallback((s: string) => {
    setToast(s);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), TOAST_MS);
  }, []);
  return { toast, show };
}

/** Copies a text and confirms it with a toast that shows the start of what was copied. */
export function makeCopier(show: (s: string) => void, copiedLabel: string) {
  return async (s: string) => { await copyText(s); show(copiedLabel + ': ' + ellipsis(s)); };
}
