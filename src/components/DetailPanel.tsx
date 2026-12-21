import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { core } from '../lib/rpc';
import type { NodeDetail, DocInfo, EditOp } from '../core/types';
import { useT } from '../lib/i18n';
import { jsonPath, PATH_FORMATS } from '../lib/paths';
import { fmtBytes } from '../lib/format';
import { EType, ETYPES, etypeOf, etypeLabelKey, toJsonLiteral, isNumberText } from '../lib/jsonValue';
import { T_FALSE, T_TRUE, T_NULL, T_OBJ, isContainer } from '../core/parser';
import { makeCopier } from '../hooks/useToast';
import { JsonEditModal } from './Modal';

/** What the value editor shows for a node before any change. */
function origValueText(d: NodeDetail): string {
  if (d.t === T_TRUE) return 'true';
  if (d.t === T_FALSE) return 'false';
  if (d.t === T_NULL || isContainer(d.t)) return '';
  return d.value ?? '';
}

export interface DetailHandle { focusValue(): void; focusKey(): void; }

interface Props {
  id: number;
  info: DocInfo;
  onEdit: (op: EditOp) => Promise<string | null>;
  onNavigate: (id: number) => void;
  onToast: (s: string) => void;
  onTable: (id: number) => void;
  onDelete: (id: number) => void;
  onRef: (r: string) => void;
}

export const DetailPanel = forwardRef<DetailHandle, Props>(function DetailPanel({ id, info, onEdit, onNavigate, onToast, onTable, onDelete, onRef }, ref) {
  const t = useT();
  const [d, setD] = useState<NodeDetail | null>(null);
  const [key, setKey] = useState('');
  const [etype, setEtype] = useState<EType>('string');
  const [val, setVal] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [modal, setModal] = useState<null | { title: string; initial: string; apply: (s: string) => Promise<string | null>; note?: string }>(null);
  const [addKey, setAddKey] = useState('');
  const [addType, setAddType] = useState<EType>('string');
  const [addVal, setAddVal] = useState('');
  const valRef = useRef<HTMLTextAreaElement & HTMLInputElement & HTMLSelectElement>(null);
  const keyRef = useRef<HTMLInputElement>(null);

  // A focus asked for before the new node's detail arrives waits for it, so typing never edits the previous node.
  const pendingFocus = useRef<'key' | 'value' | null>(null);
  const doFocus = (which: 'key' | 'value') => {
    const el = which === 'key' ? keyRef.current : valRef.current;
    el?.focus(); el?.select?.();
  };
  const fresh = d !== null && d.id === id;
  useImperativeHandle(ref, () => ({
    focusValue: () => { if (fresh) doFocus('value'); else pendingFocus.current = 'value'; },
    focusKey: () => { if (fresh) doFocus('key'); else pendingFocus.current = 'key'; },
  }), [fresh]);
  useEffect(() => {
    if (fresh && pendingFocus.current) { const w = pendingFocus.current; pendingFocus.current = null; doFocus(w); }
  }, [fresh, d]);

  useEffect(() => {
    let live = true;
    if (id < 0) { setD(null); return; }
    core.detail(id).then((x) => {
      if (!live) return;
      setD(x); setErr(null);
      if (!x) return;
      setKey(x.key ?? '');
      setEtype(etypeOf(x.t));
      setVal(origValueText(x));
    });
    return () => { live = false; };
  }, [id, info.version]);

  if (!d) return <div className="detail empty">{t('select_node')}</div>;
  // while the next node loads, the panel still shows the previous one: read-only until it arrives

  const isCont = isContainer(d.t);
  const isObj = d.t === T_OBJ;
  const editable = info.editable && fresh;
  const origType = etypeOf(d.t);
  const origVal = origValueText(d);
  const valDirty = etype !== origType || (val !== origVal && etype !== 'null' && !isCont);
  const keyDirty = d.inObject && key !== (d.key ?? '');

  const copy = makeCopier(onToast, t('copied'));

  const applyValue = async () => {
    if (!fresh) return;
    const j = toJsonLiteral(etype, val);
    if (j === null) { setErr(t('invalid_number')); return; }
    const e = await onEdit({ op: 'setValue', id: d.id, text: j });
    setErr(e);
  };
  const applyKey = async () => {
    if (!fresh) return;
    const e = await onEdit({ op: 'rename', id: d.id, key });
    setErr(e);
  };
  const addChild = async () => {
    if (!fresh) return;
    const j = toJsonLiteral(addType, addVal);
    if (j === null) { setErr(t('invalid_number')); return; }
    const e = await onEdit({ op: 'add', parent: d.id, key: isObj ? addKey : undefined, text: j });
    setErr(e);
    if (!e) { setAddKey(''); setAddVal(''); }
  };
  const editAsJson = async () => {
    const txt = await core.pretty(d.id);
    if (txt === null) { onToast(t('big_value')); return; }
    setModal({ title: t('edit_json') + ' — ' + (d.path.length ? jsonPath(d.path) : t('root')), initial: txt, apply: (s) => onEdit({ op: 'setValue', id: d.id, text: s }) });
  };
  const embedded = async () => {
    const r = await core.formatText(d.value ?? '', true);
    if (!r.ok) { onToast(t('embedded_invalid')); return; }
    const wasMin = !(d.value ?? '').includes('\n');
    setModal({
      title: t('embedded_title'), initial: r.text!,
      apply: async (s) => {
        let inner = s;
        if (wasMin) { const m = await core.formatText(s, false); if (!m.ok) return t('err_invalid_value'); inner = m.text!; }
        return onEdit({ op: 'setValue', id: d.id, text: JSON.stringify(inner) });
      },
    });
  };

  const typeLabel = (x: EType) => t(etypeLabelKey(x));

  return (
    <div className="detail">
      <section>
        <h3>{t('path')}</h3>
        <div className="crumbs">
          <button className="crumb" onClick={() => onNavigate(0)}>{t('root')}</button>
          {d.path.map((s, k) => (
            <span key={k}><span className="sep">›</span><button className="crumb" onClick={async () => {
              // navigate to ancestor at depth k+1
              let x = d.id; for (let up = d.path.length - 1; up > k; up--) x = await core.parent(x);
              onNavigate(x);
            }}>{'i' in s ? `[${s.i}]` : s.k}</button></span>
          ))}
        </div>
        <div className="pathcopy">
          {PATH_FORMATS.map(f => {
            const p = f.fn(d.path);
            return (
              <button key={f.id} className="pathbtn" title={p} onClick={() => copy(p)}>
                <span className="lab">{f.label}</span><code>{p}</code><span className="cp">⧉</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="meta">
        <span className={'typepill t' + d.t}>{t('t' + d.t)}</span>
        {isCont && <span>{t(isObj ? 'props_n' : 'children_n', { n: d.n })}</span>}
        <span>{fmtBytes(d.size)}</span>
        <span>{t('at_line', { l: d.line, c: d.col })}</span>
      </section>

      {(d.nt || d.nref || d.nid) && (
        <section className="newton">
          {d.nt && <div><span className="badge type">{d.nt}</span> <small>{t('newtonsoft_type')}</small></div>}
          {d.nid && <div><span className="badge id">$id {d.nid}</span></div>}
          {d.nref && <button className="btn small" onClick={() => onRef(d.nref!)}>{t('goto_ref', { r: d.nref })}</button>}
        </section>
      )}

      {!editable && <p className="readonly">{t(info.readOnly || 'readonly_error')}</p>}

      {d.inObject && (
        <section>
          <h3>{t('key')}</h3>
          <div className="row">
            <input ref={keyRef} className="inp" value={key} disabled={!editable} spellCheck={false}
              onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && keyDirty) applyKey(); if (e.key === 'Escape') setKey(d.key ?? ''); }} />
            {keyDirty && <button className="btn primary small" onClick={applyKey}>{t('rename')}</button>}
          </div>
        </section>
      )}

      <section>
        <h3>{t('value')}</h3>
        <div className="row">
          <select className="inp sel" value={etype} disabled={!editable} onChange={(e) => {
            const nt = e.target.value as EType; setEtype(nt);
            if (nt === 'boolean') setVal(val === 'true' ? 'true' : 'false');
            if ((nt === 'string' || nt === 'number') && (etype === 'boolean' || etype === 'null' || isCont)) setVal('');
          }}>
            {ETYPES.map(o => <option key={o} value={o}>{typeLabel(o)}</option>)}
          </select>
        </div>
        {etype === 'string' && !d.truncated && (
          <textarea ref={valRef} className="inp val" value={val} disabled={!editable} spellCheck={false}
            rows={Math.min(12, Math.max(2, Math.ceil(val.length / 38) + (val.match(/\n/g)?.length ?? 0)))}
            onChange={(e) => setVal(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); applyValue(); } if (e.key === 'Escape') setVal(origVal); }} />
        )}
        {d.truncated && <p className="readonly">{t('big_value')}</p>}
        {etype === 'number' && (
          <input ref={valRef} className={'inp' + (val && !isNumberText(val) ? ' bad' : '')} value={val} disabled={!editable} spellCheck={false}
            onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') applyValue(); if (e.key === 'Escape') setVal(origVal); }} />
        )}
        {etype === 'boolean' && (
          <div className="seg">
            {['true', 'false'].map(b => <button key={b} disabled={!editable} className={'segbtn' + (val === b ? ' on' : '')} onClick={() => setVal(b)}>{b}</button>)}
          </div>
        )}
        {(isCont && etype === origType) && (
          <div className="row wrap">
            <button className="btn small" disabled={!editable} onClick={editAsJson}>{t('edit_json')}</button>
            {d.tb && <button className="btn small" onClick={() => onTable(d.id)}>{t('view_table')}</button>}
          </div>
        )}
        {d.embeddedJson && etype === 'string' && !valDirty && (
          <div className="row"><button className="btn small" onClick={embedded}>{t('embedded_json')}</button></div>
        )}
        {valDirty && editable && (
          <div className="row">
            <button className="btn primary small" onClick={applyValue}>{t('apply')}</button>
            <button className="btn small" onClick={() => { setEtype(origType); setVal(origVal); setErr(null); }}>{t('revert')}</button>
          </div>
        )}
        {err && <p className="err">{err}</p>}
      </section>

      {isCont && editable && (
        <section>
          <h3>{isObj ? t('add_prop') : t('add_item')}</h3>
          {isObj && <input className="inp" placeholder={t('new_key')} value={addKey} spellCheck={false} onChange={(e) => setAddKey(e.target.value)} />}
          <div className="row">
            <select className="inp sel" value={addType} onChange={(e) => setAddType(e.target.value as EType)}>
              {ETYPES.map(o => <option key={o} value={o}>{typeLabel(o)}</option>)}
            </select>
            {(addType === 'string' || addType === 'number') && <input className="inp grow" placeholder={t('value')} value={addVal} spellCheck={false}
              onChange={(e) => setAddVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addChild(); }} />}
            {addType === 'boolean' && <select className="inp sel" value={addVal || 'false'} onChange={(e) => setAddVal(e.target.value)}><option>true</option><option>false</option></select>}
            <button className="btn small" disabled={isObj && !addKey} onClick={addChild}>{t('add')}</button>
          </div>
        </section>
      )}

      {!d.isRoot && editable && (
        <section>
          <button className="btn danger small" onClick={() => onDelete(d.id)}>{t('delete')}</button>
        </section>
      )}

      {modal && <JsonEditModal title={modal.title} initial={modal.initial} note={modal.note} onApply={modal.apply} onClose={() => setModal(null)} />}
    </div>
  );
});
