export function Highlight({ text, q, cs }: { text: string; q: string; cs: boolean }) {
  const shown = text.length > 400 ? text.slice(0, 400) + '…' : text;
  if (!q) return <>{shown}</>;
  const hay = cs ? shown : shown.toLowerCase();
  const nd = cs ? q : q.toLowerCase();
  const parts: React.ReactNode[] = [];
  let i = 0, k = 0;
  for (;;) {
    const j = hay.indexOf(nd, i);
    if (j < 0) break;
    if (j > i) parts.push(shown.slice(i, j));
    parts.push(<mark key={k++}>{shown.slice(j, j + nd.length)}</mark>);
    i = j + nd.length;
  }
  if (!parts.length) return <>{shown}</>;
  parts.push(shown.slice(i));
  return <>{parts}</>;
}
