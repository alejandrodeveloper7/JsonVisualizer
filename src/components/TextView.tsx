import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { core } from '../lib/rpc';
import type { DocInfo } from '../core/types';
import { VirtualList, VirtualListHandle } from './VirtualList';
import { useT } from '../lib/i18n';

const LH = 20;

export interface TextHandle { gotoLine(l: number): void; }

interface Props {
  info: DocInfo;
  onApplyText: (text: string) => Promise<void>;
  onDirty: (d: boolean) => void;
}

export const TextView = forwardRef<TextHandle, Props>(function TextView({ info, onApplyText, onDirty }, ref) {
  const t = useT();
  const [full, setFull] = useState<string | null | undefined>(undefined);
  const [text, setText] = useState('');
  const ta = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const vlist = useRef<VirtualListHandle>(null);
  const [errLine, setErrLine] = useState<number | null>(null);
  const [liveErr, setLiveErr] = useState<string | null>(null);
  const pendingLine = useRef<number | null>(null);

  useEffect(() => {
    let live = true;
    core.fullText().then((s) => { if (!live) return; setFull(s); setText(s ?? ''); onDirty(false); });
    return () => { live = false; };
  }, [info.version, info.name]);

  useEffect(() => { setErrLine(info.error ? info.error.line : null); }, [info.error]);

  const dirty = full !== undefined && full !== null && text !== full;
  useEffect(() => { onDirty(dirty); }, [dirty]);

  useEffect(() => {
    if (!dirty) { setLiveErr(null); return; }
    const h = setTimeout(async () => {
      const r = await core.validate(text);
      setLiveErr(r.ok ? null : t('invalid_json', { m: t(r.error!.code, { x: r.error!.extra || '' }), l: r.error!.line, c: r.error!.col }));
      setErrLine(r.ok ? null : r.error!.line);
    }, 300);
    return () => clearTimeout(h);
  }, [text, dirty]);

  const gotoLine = useCallback((l: number) => {
    if (full === null) { vlist.current?.scrollToIndex(l - 1, 'center'); return; }
    const el = ta.current;
    if (!el) { pendingLine.current = l; return; }
    let pos = 0;
    for (let k = 1; k < l; k++) { const n = text.indexOf('\n', pos); if (n < 0) break; pos = n + 1; }
    const endPos = text.indexOf('\n', pos);
    el.focus();
    el.setSelectionRange(pos, endPos < 0 ? text.length : endPos);
    el.scrollTop = Math.max(0, (l - 1) * LH - el.clientHeight / 2);
  }, [full, text]);

  useImperativeHandle(ref, () => ({ gotoLine }), [gotoLine]);
  useEffect(() => { if (pendingLine.current && full !== undefined) { const l = pendingLine.current; pendingLine.current = null; setTimeout(() => gotoLine(l), 30); } }, [full, gotoLine]);

  if (full === undefined) return <div className="empty-view">{t('loading')}</div>;

  if (full === null) {
    return (
      <div className="textview">
        <div className="textbar"><span>{t('text_readonly')}</span></div>
        <VirtualList ref={vlist} className="lines" count={info.lineCount} rowHeight={LH}
          render={(i, top) => <LineRow key={i} i={i} top={top} err={errLine === i + 1} />} />
      </div>
    );
  }

  const lineCount = text.split('\n').length;
  return (
    <div className="textview">
      {dirty && (
        <div className="textbar">
          <span>{t('text_modified')}</span>
          {liveErr && <span className="err">{liveErr}</span>}
          <button className="btn small" onClick={() => setText(full)}>{t('text_discard')}</button>
          <button className="btn primary small" onClick={() => onApplyText(text)}>{t('text_apply')}</button>
        </div>
      )}
      <div className="editor">
        <div className="gutter" ref={gutter}>
          <div style={{ height: lineCount * LH + 40, position: 'relative' }}>
            <GutterLines count={lineCount} errLine={errLine} scrollRef={ta} />
          </div>
        </div>
        <textarea ref={ta} className="code" spellCheck={false} wrap="off" value={text} readOnly={!!info.readOnly}
          onChange={(e) => setText(e.target.value)}
          onScroll={(e) => { if (gutter.current) gutter.current.scrollTop = (e.target as HTMLTextAreaElement).scrollTop; }}
          onKeyDown={(e) => {
            if (e.key === 'Tab') {
              e.preventDefault();
              const el = e.currentTarget, s = el.selectionStart;
              const v = el.value.slice(0, s) + '  ' + el.value.slice(el.selectionEnd);
              setText(v); requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = s + 2; });
            }
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && dirty) { e.preventDefault(); onApplyText(text); }
          }} />
      </div>
    </div>
  );
});

function GutterLines({ count, errLine, scrollRef }: { count: number; errLine: number | null; scrollRef: React.RefObject<HTMLTextAreaElement> }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const h = () => setTick(x => x + 1);
    el.addEventListener('scroll', h);
    window.addEventListener('resize', h);
    return () => { el.removeEventListener('scroll', h); window.removeEventListener('resize', h); };
  }, [scrollRef]);
  const el = scrollRef.current;
  const st = el ? el.scrollTop : 0, h = el ? el.clientHeight : 800;
  const first = Math.max(0, Math.floor((st - 8) / LH) - 2), last = Math.min(count, Math.ceil((st + h) / LH) + 2);
  const out = [];
  for (let i = first; i < last; i++) out.push(<div key={i} className={'gl' + (errLine === i + 1 ? ' gerr' : '')} style={{ top: 8 + i * LH }}>{i + 1}</div>);
  return <>{out}</>;
}

function LineRow({ i, top, err }: { i: number; top: number; err: boolean }) {
  const [s, setS] = useState<string | null>(null);
  useEffect(() => { let live = true; core.lines(i, 1).then(r => { if (live) setS(r[0] ?? ''); }); return () => { live = false; }; }, [i]);
  return (
    <div className={'line' + (err ? ' lerr' : '')} style={{ top, height: LH }}>
      <span className="ln">{i + 1}</span><span className="lt">{s}</span>
    </div>
  );
}
