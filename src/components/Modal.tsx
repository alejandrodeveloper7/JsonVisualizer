import { useEffect, useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import { core } from '../lib/rpc';

export function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <div className="modal-title">{title}<button className="icon-btn" onClick={onClose} aria-label="close">✕</button></div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmModal({ title, message, actions, onClose }: {
  title: string; message: string; onClose: () => void;
  actions: { label: string; kind?: 'primary' | 'danger'; run: () => void }[];
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <p className="modal-msg">{message}</p>
      <div className="modal-actions">
        {actions.map((a, i) => <button key={i} className={'btn ' + (a.kind || '')} onClick={a.run}>{a.label}</button>)}
      </div>
    </Modal>
  );
}

// Text editor for a JSON value with live validation (tolerant parser).
export function JsonEditModal({ title, initial, onApply, onClose, note }: {
  title: string; initial: string; note?: string;
  onApply: (text: string) => Promise<string | null>; onClose: () => void;
}) {
  const t = useT();
  const [text, setText] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { ta.current?.focus(); }, []);
  useEffect(() => {
    const h = setTimeout(async () => {
      const r = await core.validate(text);
      setErr(r.ok ? null : t('invalid_json', { m: t(r.error!.code, { x: r.error!.extra || '' }), l: r.error!.line, c: r.error!.col }));
    }, 200);
    return () => clearTimeout(h);
  }, [text]);
  const apply = async () => {
    if (err) return;
    setBusy(true);
    const e = await onApply(text);
    setBusy(false);
    if (e) setErr(e); else onClose();
  };
  return (
    <Modal title={title} onClose={onClose} wide>
      {note && <p className="modal-note">{note}</p>}
      <textarea ref={ta} className="code-edit" spellCheck={false} value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); apply(); }
          if (e.key === 'Tab') {
            e.preventDefault();
            const el = e.currentTarget, s = el.selectionStart;
            const v = el.value.slice(0, s) + '  ' + el.value.slice(el.selectionEnd);
            setText(v); requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = s + 2; });
          }
        }} />
      <div className="modal-actions">
        <span className={'valid ' + (err ? 'bad' : 'good')}>{err ?? '✓ ' + t('no_issues')}</span>
        <button className="btn" onClick={onClose}>{t('cancel')}</button>
        <button className="btn primary" disabled={!!err || busy} onClick={apply}>{t('apply')} <kbd>Ctrl+Enter</kbd></button>
      </div>
    </Modal>
  );
}
