import { useState } from 'react';
import { core } from '../lib/rpc';
import { BLOCK_MODES, CIPHER_ALGOS, DocInfo, UnlockInput } from '../core/types';
import { cipherLabel } from '../lib/cipherText';
import { useT } from '../lib/i18n';

/** Key form for encrypted (or unknown binary) files. The key stays in this component and the worker. */
export function UnlockPanel({ onUnlocked }: { onUnlocked: (info: DocInfo) => void }) {
  const t = useT();
  const [inp, setInp] = useState<UnlockInput>({ key: '', algo: 'auto', mode: 'auto' });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const set = (k: keyof UnlockInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFailed(false);
    setInp(x => ({ ...x, [k]: k === 'iterations' ? (Number(e.target.value) || undefined) : e.target.value }));
  };
  const go = async () => {
    if (!inp.key || busy) return;
    setBusy(true); setFailed(false);
    try {
      const info = await core.unlock({ ...inp, salt: inp.salt || undefined, iv: inp.iv || undefined });
      if (info) onUnlocked(info); else setFailed(true);
    } finally { setBusy(false); }
  };
  return (
    <form className="hexform unlock" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <h3>{t('unlock_title')}</h3>
      <p className="hint">{t('unlock_hint')}</p>
      <div className="row">
        <input className="inp grow" type={show ? 'text' : 'password'} autoFocus spellCheck={false} autoComplete="off"
          placeholder={t('unlock_key')} aria-label={t('unlock_key')} value={inp.key} onChange={set('key')} />
        <button type="button" className="btn small" onClick={() => setShow(s => !s)}>{t('unlock_show')}</button>
        <button type="submit" className="btn primary small" disabled={!inp.key || busy}>{busy ? t('unlock_trying') : t('unlock_go')}</button>
      </div>
      <details>
        <summary>{t('unlock_advanced')}</summary>
        <div className="unlock-grid">
          <label>{t('unlock_salt')}<input className="inp" spellCheck={false} value={inp.salt ?? ''} onChange={set('salt')} /></label>
          <label>{t('unlock_iv')}<input className="inp" spellCheck={false} value={inp.iv ?? ''} onChange={set('iv')} /></label>
          <label>{t('unlock_iterations')}<input className="inp" inputMode="numeric" placeholder="1000 / 10000" value={inp.iterations ?? ''} onChange={set('iterations')} /></label>
          <label>{t('unlock_algo')}
            <select className="inp sel" value={inp.algo} onChange={set('algo')}>
              <option value="auto">{t('unlock_auto')}</option>
              {CIPHER_ALGOS.map(a => <option key={a} value={a}>{cipherLabel(a, t)}</option>)}
            </select>
          </label>
          <label>{t('unlock_mode')}
            <select className="inp sel" value={inp.mode} onChange={set('mode')}>
              <option value="auto">{t('unlock_auto')}</option>
              {BLOCK_MODES.map(m => <option key={m} value={m}>{t('bm_' + m)}</option>)}
            </select>
          </label>
        </div>
      </details>
      {failed && <p className="err">{t('unlock_failed')}</p>}
    </form>
  );
}
