import { useEffect } from 'react';

export interface GlobalShortcuts {
  open(): void;
  save(asNew: boolean): void;
  find(): void;
  findNext(dir: 1 | -1): void;
  undo(): void;
  redo(): void;
}

/** Window-wide shortcuts. Undo/redo are left to text fields when one has the focus. */
export function useGlobalShortcuts(s: GlobalShortcuts) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const tag = (e.target as HTMLElement)?.tagName;
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const k = e.key.toLowerCase();
      if (mod && k === 'o') { e.preventDefault(); s.open(); }
      else if (mod && k === 's') { e.preventDefault(); s.save(e.shiftKey); }
      else if (mod && k === 'f') { e.preventDefault(); s.find(); }
      else if (e.key === 'F3') { e.preventDefault(); s.findNext(e.shiftKey ? -1 : 1); }
      else if (mod && k === 'z' && !inField) { e.preventDefault(); if (e.shiftKey) s.redo(); else s.undo(); }
      else if (mod && k === 'y' && !inField) { e.preventDefault(); s.redo(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [s.open, s.save, s.find, s.findNext, s.undo, s.redo]);
}
