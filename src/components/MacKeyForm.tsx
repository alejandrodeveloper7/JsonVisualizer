import { useState } from 'react';
import { core } from '../lib/rpc';
import type { DocInfo } from '../core/types';
import { useT } from '../lib/i18n';

/** Shown while a file is read-only because its HMAC key was not found: verifies the signature with
 *  the key typed here and makes the file editable. The key stays in this component and the worker. */
export function MacKeyForm({ onUnlocked, onFailed }: { onUnlocked: (info: DocInfo) => void; onFailed: () => void }) {
  const t = useT();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!key || busy) return;
    setBusy(true);
    try {
      const info = await core.addMacKey(key);
      if (info) onUnlocked(info); else onFailed();
    } finally { setBusy(false); }
  };
  return (
    <form className="mackey" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <input className="inp" type="password" autoComplete="off" spellCheck={false} placeholder={t('mac_key')} aria-label={t('mac_key')}
        value={key} onChange={(e) => setKey(e.target.value)} />
      <button type="submit" className="btn primary small" disabled={!key || busy}>{busy ? t('unlock_trying') : t('mac_key_go')}</button>
    </form>
  );
}
