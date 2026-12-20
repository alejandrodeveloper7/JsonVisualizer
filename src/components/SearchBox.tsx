import { forwardRef } from 'react';
import type { SearchOpts } from '../core/types';
import { useT } from '../lib/i18n';
import { Icon, I } from './Icon';

export interface SearchState { ids: number[]; capped: boolean; cur: number }

interface Props {
  q: string;
  opts: SearchOpts;
  results: SearchState | null;
  onQuery: (q: string) => void;
  onOpts: (f: (o: SearchOpts) => SearchOpts) => void;
  onFind: (dir: 1 | -1) => void;
  onClear: () => void;
}

/** Search field with key/value/case toggles and previous/next. At least one of keys/values stays on. */
export const SearchBox = forwardRef<HTMLInputElement, Props>(function SearchBox({ q, opts, results, onQuery, onOpts, onFind, onClear }, ref) {
  const t = useT();
  return (
    <div className="search">
      <Icon d={I.search} size={15} />
      <input ref={ref} value={q} placeholder={t('search_ph')} spellCheck={false}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); onFind(e.shiftKey ? -1 : 1); }
          if (e.key === 'Escape') onClear();
        }} />
      {results && <span className="count">{results.ids.length ? `${results.cur + 1}/${results.ids.length}${results.capped ? '+' : ''}` : t('no_results')}</span>}
      <button className={'chip' + (opts.keys ? ' on' : '')} onClick={() => onOpts(o => ({ ...o, keys: !o.keys || !o.values }))} title={t('keys')}>{t('keys')}</button>
      <button className={'chip' + (opts.values ? ' on' : '')} onClick={() => onOpts(o => ({ ...o, values: !o.values || !o.keys }))} title={t('values')}>{t('values')}</button>
      <button className={'chip' + (opts.caseSensitive ? ' on' : '')} onClick={() => onOpts(o => ({ ...o, caseSensitive: !o.caseSensitive }))} title={t('case')}>Aa</button>
      <button className="tbtn icon sm" onClick={() => onFind(-1)} title="Shift+F3"><Icon d={I.up} size={14} /></button>
      <button className="tbtn icon sm" onClick={() => onFind(1)} title="F3"><Icon d={I.down} size={14} /></button>
    </div>
  );
});
