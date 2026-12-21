// Small display helpers shared by the whole UI. Search here before writing a new one.

/** "1.2 KB", "3.4 MB"… */
export function fmtBytes(n: number): string {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 ** 3) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return (n / 1024 ** 3).toFixed(2) + ' GB';
}

/** File name of a Windows or POSIX path. */
export const baseName = (p: string) => p.split(/[\\/]/).pop() || p;

/** Cuts a text for a toast or a tooltip. */
export const ellipsis = (s: string, max = 60) => (s.length > max ? s.slice(0, max) + '…' : s);

/** Same path or name with another extension: withExt('C:\\saves\\slot1.dat', '.json') → 'C:\\saves\\slot1.json'. */
export const withExt = (p: string, ext: string) => p.replace(/(\.[^.\\/]*)?$/, ext);
