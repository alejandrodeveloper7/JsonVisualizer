import { useEffect, useRef, useState } from 'react';
import { core } from '../lib/rpc';
import type { DocInfo, SchemaFail } from '../core/types';
import { useT } from '../lib/i18n';
import { useStoredState } from '../hooks/useStoredState';

const EXAMPLE = `version: int32
playerName: string
hp: float
position: float[3]
items: Item[]

struct Item {
  id: int32
  name: string
}`;

/**
 * BinaryWriter schema form for unknown binaries. The schema is remembered per file name
 * (it describes the format, nothing secret) and tried again when the same file is opened.
 */
export function SchemaPanel({ name, autoRun, onRead }: { name: string; autoRun: boolean; onRead: (info: DocInfo) => void }) {
  const t = useT();
  const [saved, setSaved] = useStoredState<Record<string, string>>('schemas', () => ({}));
  const [text, setText] = useState(saved[name] ?? '');
  const [fail, setFail] = useState<SchemaFail | null>(null);
  const [busy, setBusy] = useState(false);
  const auto = useRef(autoRun && !!saved[name]);

  const go = async (schema = text) => {
    if (!schema.trim() || busy) return;
    setBusy(true); setFail(null);
    try {
      const r = await core.readSchema(schema);
      if (r?.info) { setSaved(s => ({ ...s, [name]: schema })); onRead(r.info); }
      else if (r?.fail) setFail(r.fail);
    } finally { setBusy(false); }
  };
  // a schema remembered for this file name is tried once when the file opens
  useEffect(() => { if (auto.current) { auto.current = false; go(saved[name]); } }, []);

  return (
    <form className="hexform schema" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <h3>{t('schema_title')}</h3>
      <p className="hint">{t('schema_hint')}</p>
      <textarea className="inp code" spellCheck={false} rows={8} placeholder={EXAMPLE} value={text}
        onChange={(e) => { setText(e.target.value); setFail(null); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); go(); } }} />
      <div className="row">
        <button type="submit" className="btn primary small" disabled={!text.trim() || busy}>{t('schema_go')}</button>
        <span className="hint">{t('schema_ctrl_enter')}</span>
      </div>
      {fail && <p className="err">{describeFail(fail, t)}</p>}
      <details>
        <summary>{t('schema_help_title')}</summary>
        <pre className="schema-help">{t('schema_help')}</pre>
      </details>
    </form>
  );
}

/** "Línea 3: tipo desconocido Itme" / "items[2].name: el archivo se acaba en el byte 120" */
function describeFail(f: SchemaFail, t: (k: string, v?: Record<string, string | number>) => string): string {
  const msg = t(f.code, { x: f.extra, o: `${f.offset} (0x${f.offset.toString(16)})` }); // the hex view shows offsets in hex
  if (f.line) return t('schema_at_line', { l: f.line }) + msg;
  return (f.path ? f.path + ': ' : '') + msg;
}
