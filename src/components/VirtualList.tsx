import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';

// Fixed-height virtual list that also copes with more rows than a browser can
// scroll natively (very large files): the scrollbar is scaled when needed.
const MAX_H = 12_000_000;

export interface VirtualListHandle {
  scrollToIndex(i: number, align?: 'auto' | 'center'): void;
  focus(): void;
  visibleRange(): [number, number];
}

interface Props {
  count: number;
  rowHeight: number;
  render: (index: number, top: number) => React.ReactNode;
  onRange?: (first: number, last: number) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  className?: string;
  header?: React.ReactNode;     // sticky header inside the scroll area (tables)
  headerHeight?: number;
  width?: number;               // content width (for horizontal scrolling)
}

export const VirtualList = forwardRef<VirtualListHandle, Props>(function VirtualList(
  { count, rowHeight, render, onRange, onKeyDown, className, header, headerHeight = 0, width }, ref) {
  const el = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [vh, setVh] = useState(600);

  useLayoutEffect(() => {
    const e = el.current!;
    const ro = new ResizeObserver(() => setVh(e.clientHeight));
    ro.observe(e);
    setVh(e.clientHeight);
    return () => ro.disconnect();
  }, []);

  const bodyH = Math.max(0, vh - headerHeight);
  const virtH = count * rowHeight;
  const H = Math.min(virtH, MAX_H);
  const maxScroll = Math.max(0, H - bodyH);
  const maxVirt = Math.max(0, virtH - bodyH);
  const ratio = maxScroll > 0 ? maxVirt / maxScroll : 1;
  const st = Math.min(scrollTop, maxScroll);
  const virtTop = st * ratio;
  const first = Math.max(0, Math.floor(virtTop / rowHeight));
  const offset = virtTop - first * rowHeight;
  const visible = Math.ceil(bodyH / rowHeight) + 2;
  const last = Math.min(count - 1, first + visible);

  useEffect(() => { onRange?.(first, last); }, [first, last, onRange]);

  const scrollToIndex = useCallback((i: number, align: 'auto' | 'center' = 'auto') => {
    const e = el.current; if (!e) return;
    const curVirt = e.scrollTop * ratio;
    const target = i * rowHeight;
    let nv = curVirt;
    if (align === 'center') nv = target - bodyH / 2 + rowHeight / 2;
    else if (target < curVirt) nv = target;
    else if (target + rowHeight > curVirt + bodyH) nv = target + rowHeight - bodyH;
    nv = Math.max(0, Math.min(maxVirt, nv));
    e.scrollTop = nv / ratio;
    setScrollTop(e.scrollTop);
  }, [ratio, rowHeight, bodyH, maxVirt]);

  useImperativeHandle(ref, () => ({
    scrollToIndex,
    focus: () => el.current?.focus(),
    visibleRange: () => [first, last],
  }), [scrollToIndex, first, last]);

  const items: React.ReactNode[] = [];
  for (let i = first; i <= last; i++) items.push(render(i, st + headerHeight - offset + (i - first) * rowHeight));

  return (
    <div ref={el} className={'vlist ' + (className || '')} tabIndex={0}
      onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)} onKeyDown={onKeyDown}>
      <div style={{ height: H + headerHeight, width: width ?? '100%', position: 'relative' }}>
        {header && <div className="vlist-header" style={{ height: headerHeight, width: width ?? '100%' }}>{header}</div>}
        {items}
      </div>
    </div>
  );
});
