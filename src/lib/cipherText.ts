// How ciphers and layers are named in the interface. The words come from i18n.ts; this only
// puts them together ("AES-CBC", "Rijndael-256-CFB-8", "SHA-256 of the key (first 16 bytes)").
import { CipherInfo, isCipherLayer } from '../core/types';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** "AES-CBC", "TripleDES/DES-CFB-8", "RC4". */
export function cipherLabel(mode: string, t: T): string {
  const [algo, bm] = mode.split('-');
  return bm ? `${t('alg_' + algo)}-${t('bm_' + bm)}` : t('alg_' + algo);
}

/** Name of a detected layer in the format bar. */
export const layerLabel = (layer: string, t: T) => (isCipherLayer(layer) ? cipherLabel(layer, t) : t('l_' + layer));

/** How the key was obtained: "key as text", "PBKDF2 (SHA1, 1000)", "SHA-256 of the key (first 16 bytes)". */
export function keyFormLabel(form: string, t: T): string {
  const [base, cut] = form.split(':');
  const p = base.split('-');
  if (p[0] === 'pbkdf2') return `${t('kf_pbkdf2')} (${p[1].toUpperCase()}, ${p[2]})`;
  if (p[0] === 'pdb') return `${t('kf_pdb')} (${p[1].toUpperCase()}, ${p[2]}, ${p[3] === 'mono' ? 'Mono' : '.NET'})`;
  const s = t('kf_' + base);
  return cut ? `${s} (${t('kf_cut', { n: cut })})` : s;
}

/** "AES-CBC · key as text · IV at the start of the file · HMAC-SHA-256" */
export function describeCipher(c: CipherInfo, t: T): string {
  const parts = [cipherLabel(c.mode, t), keyFormLabel(c.keyForm, t)];
  if (c.ivSource !== 'none') parts.push(t('iv_' + c.ivSource));
  if (['zeros', 'ansix923', 'iso10126'].includes(c.padding)) parts.push(t('pad_' + c.padding));
  if (c.mac) {
    const unknown = c.mac.startsWith('unknown-');
    parts.push(`HMAC-${c.mac.replace('unknown-', '').toUpperCase().replace('SHA', 'SHA-')}` + (unknown ? ' ' + t('mac_unknown') : ''));
  }
  return parts.join(' · ');
}
