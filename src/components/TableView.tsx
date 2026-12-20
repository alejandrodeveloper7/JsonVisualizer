import { useCallback, useEffect, useRef, useState } from 'react';
import { core } from '../lib/rpc';
import type { TableInfo, TableRow, Cell, EditOp } from '../core/types';
import { VirtualList } from './VirtualList';
import { useT } from '../lib/i18n';
import { jsonPath } from '../lib/paths';
import { inferJsonLiteral } from '../lib/jsonValue';
import { startHorizontalDrag } from '../lib/drag';
import { isContainer } from '../core/parser';

const RH = 26;
const IDX_W = 64;

interface Props {
  tableId: number;
  version: number;
  selected: number;
  editable: boolean;
  onSelect: (id: number) => void;
  onOpenInTree: (id: number) => void;
  onEdit: (op: EditOp) => Promise<string | null>;
}


export function TableView({ tableId, version, selected, editable, onSelect, onOpenInTree, onEdit }: Props) {
  const t = useT();
  const [info, setInfo] = useState<TableInfo | null>(null);
  const [sort, setSort] = useState<{ col: string; desc: boolean } | null>(null);
  const [widths, setWidths] = useState<number[]>([]);
  const cache = useRef(new Map<number, TableRow>());
  const [, setTick] = useState(0);
  const [editing, setEditing] = useState<{ cell: Cell; text: string } | null>(null);
  const range = useRef<[number, number]>([0, 0]);
  const gen = useRef(0);

  useEffect(() => {
    if (tableId < 0) { setInfo(null); return; }
    core.tableInfo(tableId).then((ti) => {
      setInfo(ti);
      setWidths(ti.cols.map(() => 160).concat(ti.hasValueCol ? [160] : []));
    }).catch(() => setInfo(null));
  }, [tableId, version]);

  const cols = info ? info.cols : [];
  const load = useCallback(async (f: number, l: number) => {
    if (!info) return;
    let miss = false;
    for (let i = f; i <= l; i++) if (!cache.current.has(i)) { miss = true; break; }
    if (!miss) return;
    const g = gen.current;
    const s = Math.max(0, f - 30), n = l - s + 60;
    const rows = await core.tableRows(info.id, s, n, info.cols, sort ? sort.col : null, !!sort?.desc);
    if (g !== gen.current) return;
    rows.forEach((r, k) => cache.current.set(s + k, r));
    setTick(x => x + 1);
  }, [info, sort]);

  useEffect(() => { gen.current++; cache.current = new Map(); load(range.current[0], range.current[1]); }, [info, sort, version, load]);
  const onRange = useCallback((f: number, l: number) => { range.current = [f, l]; load(f, l); }, [load]);

  if (tableId < 0 || !info) return <div className="empty-view">{t('table_none')}</div>;

  const allCols = info.hasValueCol ? [...cols, ''] : cols;
  const totalW = IDX_W + widths.reduce((a, b) => a + b, 0);

  const startResize = (k: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const w0 = widths[k];
    startHorizontalDrag(e, dx => setWidths(ws => ws.map((w, i) => (i === k ? Math.max(50, w0 + dx) : w))));
  };

  const header = (
    <div className="thead" style={{ width: totalW }}>
      <div className="th idx" style={{ width: IDX_W }}>#</div>
      {allCols.map((c, k) => (
        <div key={k} className={'th' + (sort?.col === c ? ' sorted' : '')} style={{ width: widths[k] }}
          onClick={() => setSort(s => (s?.col === c ? (s.desc ? null : { col: c, desc: true }) : { col: c, desc: false }))}>
          <span className="thl">{c === '' ? t('table_col_value') : c}</span>
          {sort?.col === c && <span className="arrow">{sort.desc ? '▼' : '▲'}</span>}
          <span className="rsz" onMouseDown={(e) => startResize(k, e)} onClick={(e) => e.stopPropagation()} />
        </div>
      ))}
    </div>
  );

  const renderCell = (c: Cell | null, k: number, rowId: number) => {
    const w = widths[k];
    if (!c) return <div key={k} className="td missing" style={{ width: w }} onMouseDown={() => onSelect(rowId)} />;
    const isCont = isContainer(c.t);
    const isEditing = editing && editing.cell.id === c.id;
    return (
      <div key={k} className={'td t' + c.t + (selected === c.id ? ' sel' : '')} style={{ width: w }}
        onMouseDown={() => onSelect(c.id)}
        onDoubleClick={() => {
          if (isCont) onOpenInTree(c.id);
          else if (editable) setEditing({ cell: c, text: c.v });
        }} title={c.v.length > 30 ? c.v : undefined}>
        {isEditing ? (
          <input autoFocus className="cell-edit" value={editing!.text}
            onChange={(e) => setEditing({ cell: c, text: e.target.value })}
            onBlur={() => setEditing(null)}
            onKeyDown={async (e) => {
              if (e.key === 'Escape') setEditing(null);
              if (e.key === 'Enter') {
                const j = inferJsonLiteral(c.t, editing!.text);
                if (j === null) return;
                const err = await onEdit({ op: 'setValue', id: c.id, text: j });
                if (!err) setEditing(null);
              }
            }} />
        ) : isCont ? <span className="cont">{c.v}</span> : c.v}
      </div>
    );
  };

  const render = (i: number, top: number) => {
    const r = cache.current.get(i);
    if (!r) return <div key={i} className="tr placeholder" style={{ top, height: RH, width: totalW }} />;
    return (
      <div key={i} className={'tr' + (selected === r.id ? ' sel' : '')} style={{ top, height: RH, width: totalW }}>
        <div className="td idx" style={{ width: IDX_W }} onMouseDown={() => onSelect(r.id)} onDoubleClick={() => onOpenInTree(r.id)}>{r.i}</div>
        {r.cells.map((c, k) => renderCell(c, k, r.id))}
        {info.hasValueCol && renderCell(r.value, cols.length, r.id)}
      </div>
    );
  };

  return (
    <div className="tableview">
      <div className="tablebar">
        <code>{jsonPath(info.path)}</code>
        <span>{t('table_rows', { n: info.rows.toLocaleString() })}</span>
        <button className="btn small" onClick={() => onOpenInTree(info.id)}>{t('open_in_tree')}</button>
      </div>
      <VirtualList className="table" count={info.rows} rowHeight={RH} render={render} onRange={onRange}
        header={header} headerHeight={RH + 4} width={totalW} />
    </div>
  );
}
