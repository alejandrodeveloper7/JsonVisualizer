import { useT } from '../lib/i18n';
import { isTauri } from '../lib/host';
import { baseName } from '../lib/format';

/** Start screen: drop zone, open button and recent files. */
export function Welcome({ loading, recent, onOpen, onOpenPath }: {
  loading: boolean; recent: string[]; onOpen: () => void; onOpenPath: (p: string) => void;
}) {
  const t = useT();
  return (
    <div className="welcome">
      <div className="drop">
        <div className="logo big">{'{ }'}</div>
        <h1>{t('welcome_title')}</h1>
        <p>{t('welcome_sub')}</p>
        <button className="btn primary" onClick={onOpen}>{loading ? t('loading') : t('welcome_open')}</button>
        {isTauri && recent.length > 0 && (
          <div className="recent">
            <h3>{t('recent')}</h3>
            {recent.map(p => <button key={p} className="recent-item" onClick={() => onOpenPath(p)} title={p}><b>{baseName(p)}</b><small>{p}</small></button>)}
          </div>
        )}
        <p className="shortcuts"><small>{t('sc_list')}</small></p>
      </div>
    </div>
  );
}
