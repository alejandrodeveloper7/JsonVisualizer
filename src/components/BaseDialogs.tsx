import { useEffect, useRef } from 'react';
import { base } from '../lib/base';
import { Modal } from './Modal';

/** Shows an element made by the common base, which is plain DOM, inside React. */
function DomBody({ make }: { make: () => HTMLElement }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current!.replaceChildren(make()); }, []);
  return <div className="modal-body" ref={box} />;
}

/** Settings shared by several apps: language, color, new versions, bugs and ideas, license. */
export function SettingsModal({ onFound, onClose }: { onFound: (version: string) => void; onClose: () => void }) {
  return (
    <Modal title={base.t('base.settings')} onClose={onClose}>
      <DomBody make={() => base.settingsBody({ onFound: onFound as () => void })} />
      <div className="modal-actions"><button className="btn primary" autoFocus onClick={onClose}>{base.t('base.close')}</button></div>
    </Modal>
  );
}

/** A new version is out: how to update and the download page. */
export function UpdateModal({ version, onSkip, onFailed, onClose }: { version: string; onSkip: () => void; onFailed: (msg: string) => void; onClose: () => void }) {
  return (
    <Modal title={base.t('base.found', version)} onClose={onClose}>
      <DomBody make={() => base.updateBody()} />
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>{base.t('base.later')}</button>
        <button className="btn" onClick={() => { base.skip(version); onSkip(); onClose(); }}>{base.t('base.skip')}</button>
        <button className="btn primary" autoFocus onClick={() => { base.download().catch(() => onFailed(base.t('base.openFailed'))); onClose(); }}>{base.t('base.download')}</button>
      </div>
    </Modal>
  );
}
