import { useState } from 'react';
import { core } from '../lib/rpc';
import { CIPHER_MODES, CipherInfo, DocInfo, UnlockInput } from '../core/types';
import { useT } from '../lib/i18n';

/** "AES-CBC · clave como texto · IV al inicio del archivo" */
export function describeCipher(c: CipherInfo, t: (k: string) => string): string {
  const kf = c.keyForm.startsWith('pbkdf2') ? `${t('kf_pbkdf2')} (${c.keyForm.split('-').slice(1, 3).join('-').toUpperCase()}, ${c.keyForm.split('-')[3]})` : t('kf_' + c.keyForm);
  const parts = [t('l_' + c.mode.replace('-', '_')), kf, t('iv_' + c.ivSource)];
  if (c.mac) {
    const unknown = c.mac.startsWith('unknown-');
    parts.push(`HMAC-${c.mac.replace('unknown-', '').toUpperCase().replace('SHA', 'SHA-')}` + (unknown ? ' ' + t('mac_unknown') : ''));
  }
  return parts.join(' · ');
}

/** Key form for encrypted (or unknown binary) files. The key stays in this component and the worker. */
export function UnlockPanel({ onUnlocked }: { onUnlocked: (info: DocInfo) => void }) {
  const t = useT();
  const [inp, setInp] = useState<UnlockInput>({ key: '', mode: 'auto' });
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
          <label>{t('unlock_mode')}
            <select className="inp sel" value={inp.mode} onChange={set('mode')}>
              <option value="auto">{t('unlock_auto')}</option>
              {CIPHER_MODES.map(m => <option key={m} value={m}>{t('l_' + m.replace('-', '_'))}</option>)}
            </select>
          </label>
        </div>
      </details>
      {failed && <p className="err">{t('unlock_failed')}</p>}
    </form>
  );
}
