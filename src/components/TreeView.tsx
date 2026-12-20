import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { core } from '../lib/rpc';
import type { Row } from '../core/types';
import { VirtualList, VirtualListHandle } from './VirtualList';
import { useT } from '../lib/i18n';
import { Highlight } from './Highlight';
import { isContainer } from '../core/parser';

const RH = 24;

export interface TreeHandle {
  scrollToIndex(i: number, align?: 'auto' | 'center'): void;
  focus(): void;
}

interface Props {
  visCount: number;
  treeVer: number;
  selected: number;
  selIndex: number;
  query: string;
  caseSensitive: boolean;
  onSelect: (id: number, index: number) => void;
  onToggle: (id: number, open?: boolean) => void;
  onContext: (e: React.MouseEvent, row: Row, index: number) => void;
  onKey: (e: React.KeyboardEvent, rowAt: (i: number) => Promise<Row | null>) => void;
  onRef: (ref: string) => void;
  onTable: (id: number) => void;
}

export const TreeView = forwardRef<TreeHandle, Props>(function TreeView(props, ref) {
  const { visCount, treeVer, selected, query, caseSensitive } = props;
  const t = useT();
  const cache = useRef(new Map<number, Row>());
  const [, setTick] = useState(0);
  const want = useRef<[number, number]>([0, 0]);
  const inflight = useRef(0);
  const list = useRef<VirtualListHandle>(null);

  useImperativeHandle(ref, () => ({
    scrollToIndex: (i, a) => list.current?.scrollToIndex(i, a),
    focus: () => list.current?.focus(),
  }));

  const fetchRange = useCallback(async (first: number, last: number) => {
    const ver = treeVer;
    const s = Math.max(0, first - 40), e = last + 40;
    let missing = false;
    for (let i = first; i <= last; i++) if (!cache.current.has(i)) { missing = true; break; }
    if (!missing) return;
    const my = ++inflight.current;
    const rows = await core.rows(s, e - s + 1);
    if (ver !== treeVerRef.current) return;
    rows.forEach((r, k) => cache.current.set(s + k, r));
    if (cache.current.size > 4000) {
      for (const k of cache.current.keys()) if (k < s - 1000 || k > e + 1000) cache.current.delete(k);
    }
    if (my === inflight.current || true) setTick(x => x + 1);
  }, [treeVer]);

  const treeVerRef = useRef(treeVer);
  useEffect(() => {
    treeVerRef.current = treeVer;
    cache.current = new Map();
    fetchRange(want.current[0], want.current[1]);
  }, [treeVer, fetchRange]);

  const onRange = useCallback((f: number, l: number) => { want.current = [f, l]; fetchRange(f, l); }, [fetchRange]);

  const rowAt = useCallback(async (i: number): Promise<Row | null> => {
    if (i < 0 || i >= visCount) return null;
    const c = cache.current.get(i);
    if (c) return c;
    const r = await core.rows(i, 1);
    return r[0] ?? null;
  }, [visCount]);

  const render = (i: number, top: number) => {
    const r = cache.current.get(i);
    if (!r) return <div key={i} className="trow placeholder" style={{ top, height: RH }} />;
    const isCont = isContainer(r.t);
    const sel = r.id === selected;
    return (
      <div key={i} className={'trow' + (sel ? ' sel' : '') + (r.hit ? ' hit' : '')} style={{ top, height: RH }}
        onMouseDown={(e) => { if (e.button === 0 || e.button === 2) props.onSelect(r.id, i); }}
        onDoubleClick={() => isCont && props.onToggle(r.id)}
        onContextMenu={(e) => { e.preventDefault(); props.onContext(e, r, i); }}>
        <span className="indent" style={{ width: r.d * 18 }}>
          {Array.from({ length: r.d }, (_, k) => <i key={k} style={{ left: k * 18 + 8 }} />)}
        </span>
        <span className={'caret' + (isCont ? '' : ' none') + (r.x ? ' open' : '')}
          onMouseDown={(e) => { e.stopPropagation(); if (isCont) props.onToggle(r.id); props.onSelect(r.id, i); }}>
          {isCont ? <svg viewBox="0 0 10 10" width="10" height="10"><path d="M3 1.5 L7 5 L3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg> : null}
        </span>
        {r.k !== null && <span className="k"><Highlight text={r.k} q={query} cs={caseSensitive} /></span>}
        {r.ix >= 0 && <span className="ix">{r.ix}</span>}
        {(r.k !== null || r.ix >= 0) && <span className="colon">:</span>}
        {r.t === 6 && <span className="br">{'{'}<b>{r.n}</b>{'}'}</span>}
        {r.t === 5 && <span className="br">{'['}<b>{r.n}</b>{']'}</span>}
        {r.nt && <span className="badge type" title={t('newtonsoft_type')}>{r.nt}</span>}
        {r.nid && <span className="badge id">#{r.nid}</span>}
        {r.nref && <span className="badge ref" onMouseDown={(e) => { e.stopPropagation(); props.onRef(r.nref!); }}>→ #{r.nref}</span>}
        {r.tb && <span className="badge tbl" title={t('view_table')} onMouseDown={(e) => { e.stopPropagation(); props.onTable(r.id); }}>
          <svg viewBox="0 0 12 12" width="11" height="11"><rect x="1" y="1.5" width="10" height="9" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.2" /><path d="M1 4.5h10M4.5 4.5v6" stroke="currentColor" strokeWidth="1.2" /></svg>
        </span>}
        {isCont ? (!r.x && r.v ? <span className="pv"><Highlight text={r.v} q={query} cs={caseSensitive} /></span> : null)
          : <span className={'v t' + r.t}><Highlight text={r.t === 4 ? '"' + r.v + '"' : r.v} q={query} cs={caseSensitive} /></span>}
      </div>
    );
  };

  return (
    <VirtualList ref={list} className="tree" count={visCount} rowHeight={RH} render={render} onRange={onRange}
      onKeyDown={(e) => props.onKey(e, rowAt)} />
  );
});
