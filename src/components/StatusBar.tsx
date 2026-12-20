import type { DocInfo } from '../core/types';
import { useT } from '../lib/i18n';
import { fmtBytes } from '../lib/format';

/** Bottom bar: file, size, node and line counts, line endings, indentation, saved state. */
export function StatusBar({ info, path }: { info: DocInfo; path: string | null }) {
  const t = useT();
  const isJson = info.kind === 'json';
  return (
    <footer className="status">
      <span className="fname" title={path ?? info.name}>{info.name}</span>
      <span>{fmtBytes(info.fileSize)}</span>
      {isJson && <>
        <span>{info.count.toLocaleString()} {t('nodes')}</span>
        <span>{info.lineCount.toLocaleString()} {t('lines')}</span>
        <span>{info.eol}</span>
        <span>{info.indent === null ? 'minified' : info.indent === '\t' ? 'Tab' : `${info.indent.length} sp`}</span>
        <span>{t('parsed_in', { n: info.parseMs })}</span>
      </>}
      <span className="spacer" />
      <span className={info.dirty ? 'dirty' : 'clean'}>{info.dirty ? '● ' + t('modified') : t('saved')}</span>
    </footer>
  );
}
