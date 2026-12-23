import { useMemo } from 'react';
import type { DocInfo } from '../core/types';
import { useT } from '../lib/i18n';
import { Icon, I } from './Icon';
import { describeCipher, layerLabel } from '../lib/cipherText';
import { MacKeyForm } from './MacKeyForm';

/** Detected format pipeline (Base64 → gzip → JSON) and the errors/warnings chip. */
export function InfoBar({ info, onToggleIssues, onChangeSchema, onMacKey, onMacKeyFailed }: {
  info: DocInfo; onToggleIssues: () => void; onChangeSchema: () => void; onMacKey: (info: DocInfo) => void; onMacKeyFailed: () => void;
}) {
  const t = useT();
  const pipeline = useMemo(() => [...info.layers.map(l => layerLabel(l, t)), t('k_' + info.kind)], [info, t]);
  const err = info.error;
  return (
    <div className="infobar">
      <span className="pipeline" title={t('pipeline_hint')}>
        <small>{t('detected')}</small>
        {pipeline.map((p, k) => (
          <span key={k}>{k > 0 && <span className="arr">→</span>}
            <span className={'layer' + (info.cipher && info.layers[k] === info.cipher.mode ? ' locked' : '')}
              title={info.cipher && info.layers[k] === info.cipher.mode ? describeCipher(info.cipher, t) : undefined}>{p}</span>
          </span>
        ))}
        {info.layers.includes('schema') && (
          <button className="btn small" onClick={onChangeSchema} disabled={info.dirty} title={info.dirty ? t('schema_change_dirty') : undefined}>{t('schema_change')}</button>
        )}
      </span>
      {info.readOnly === 'readonly_mac' && <MacKeyForm onUnlocked={onMacKey} onFailed={onMacKeyFailed} />}
      {info.kind === 'json' && (
        <button className={'issuechip ' + (err ? 'bad' : info.warningCount ? 'warn' : 'good')} onClick={onToggleIssues}>
          <Icon d={err || info.warningCount ? I.warn : I.ok} size={14} />
          {err ? `${t('line_col', { l: err.line, c: err.col })} · ${t(err.code, { x: err.extra || '' })}`
            : info.warningCount ? `${info.warningCount} ${info.warningCount === 1 ? t('warning') : t('warnings')}` : t('no_issues')}
        </button>
      )}
    </div>
  );
}
