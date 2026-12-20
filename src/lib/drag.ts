// Mouse drag helper (panel splitter, table column resize).

/** Calls onMove with the horizontal distance from the mousedown until the button is released. */
export function startHorizontalDrag(e: React.MouseEvent, onMove: (dx: number) => void) {
  e.preventDefault();
  const x0 = e.clientX;
  const mv = (ev: MouseEvent) => onMove(ev.clientX - x0);
  const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); };
  window.addEventListener('mousemove', mv);
  window.addEventListener('mouseup', up);
}
