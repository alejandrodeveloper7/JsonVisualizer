import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { core } from '../lib/rpc';
import type { DocInfo, Issue } from '../core/types';
import { VirtualList } from './VirtualList';
import { useT } from '../lib/i18n';
import { UnlockPanel } from './UnlockPanel';
import { SchemaPanel } from './SchemaPanel';

/** Kinds that may be an encrypted save, so the key form is offered. */
const MAY_BE_ENCRYPTED = new Set(['encrypted', 'binary', 'text']);
/** Binary kinds that may be a BinaryWriter save, so the schema form is offered. */
const MAY_HAVE_SCHEMA = new Set(['binary', 'encrypted', 'messagepack', 'binaryformatter', 'bplist']);

/** `editSchema`: the user came back to change the schema, so a remembered one is shown but not run again. */
export function HexView({ info, onUnlocked, editSchema = false }: { info: DocInfo; onUnlocked: (info: DocInfo) => void; editSchema?: boolean }) {
  const t = useT();
  const msgKey = info.kind === 'binaryformatter' ? 'unsupported_binaryformatter' : info.kind === 'encrypted' ? 'unsupported_encrypted' : 'unsupported_generic';
  return (
    <div className="hexview">
      <div className="unsupported">
        <h2>{t('unsupported_title', { k: t('k_' + info.kind) })}</h2>
        <p>{t(msgKey)}</p>
        <div className="hexforms">
          {MAY_BE_ENCRYPTED.has(info.kind) && <UnlockPanel onUnlocked={onUnlocked} />}
          {MAY_HAVE_SCHEMA.has(info.kind) && <SchemaPanel key={info.name + (editSchema ? ":edit" : "")} name={info.name} autoRun={!editSchema} onRead={onUnlocked} />}
        </div>
      </div>
      <VirtualList className="hex" count={Math.ceil(info.payloadSize / 16)} rowHeight={20}
        render={(i, top) => <HexRow key={i} i={i} top={top} />} />
    </div>
  );
}

function HexRow({ i, top }: { i: number; top: number }) {
  const [r, setR] = useState<{ off: number; hex: string; asc: string } | null>(null);
  useEffect(() => { let live = true; core.hexRows(i, 1).then(x => { if (live) setR(x[0] ?? null); }); return () => { live = false; }; }, [i]);
  return (
    <div className="hexrow" style={{ top, height: 20 }}>
      <span className="off">{(i * 16).toString(16).padStart(8, '0')}</span>
      <span className="hx">{r?.hex}</span>
      <span className="as">{r?.asc}</span>
    </div>
  );
}

export function IssuesPanel({ info, onGoto, onClose }: { info: DocInfo; onGoto: (i: Issue) => void; onClose: () => void }) {
  const t = useT();
  const list = info.issues;
  const more = info.warningCount + (info.error ? 1 : 0) - list.length;
  return (
    <div className="issues">
      <div className="issues-head">
        <b>{t('issues')}</b>
        {info.nonStandard && <span className="muted">{t('nonstandard_note')}</span>}
        <button className="icon-btn" onClick={onClose} aria-label={t('close')}>✕</button>
      </div>
      <div className="issues-list">
        {list.map((is, k) => (
          <button key={k} className={'issue ' + is.kind} onClick={() => onGoto(is)}>
            <span className="ico">{is.kind === 'error' ? '●' : '▲'}</span>
            <span className="msg">{t(is.code, { x: is.extra || '' })}</span>
            <span className="loc">{t('line_col', { l: is.line, c: is.col })}</span>
          </button>
        ))}
        {more > 0 && <div className="issue more">{t('more_issues', { n: more })}</div>}
      </div>
    </div>
  );
}

export interface MenuItem { label?: string; run?: () => void; sep?: boolean; danger?: boolean; disabled?: boolean; hint?: string; }

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  useLayoutEffect(() => {
    const r = el.current!.getBoundingClientRect();
    setPos({ x: Math.min(x, window.innerWidth - r.width - 8), y: Math.min(y, window.innerHeight - r.height - 8) });
  }, [x, y]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!el.current?.contains(e.target as Node)) onClose(); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('mousedown', h); window.addEventListener('keydown', k); window.addEventListener('blur', onClose);
    return () => { window.removeEventListener('mousedown', h); window.removeEventListener('keydown', k); window.removeEventListener('blur', onClose); };
  }, [onClose]);
  return (
    <div ref={el} className="ctxmenu" style={{ left: pos.x, top: pos.y }} role="menu">
      {items.map((it, k) => it.sep ? <div key={k} className="msep" /> : (
        <button key={k} role="menuitem" className={'mitem' + (it.danger ? ' danger' : '')} disabled={it.disabled}
          onClick={() => { onClose(); it.run?.(); }}>
          <span>{it.label}</span>{it.hint && <kbd>{it.hint}</kbd>}
        </button>
      ))}
    </div>
  );
}
