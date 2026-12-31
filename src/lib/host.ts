// Host abstraction: Tauri desktop shell, or a plain browser (for development).
import { invoke } from '@tauri-apps/api/core';
import { baseName } from './format';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Version of the running app, or '' in a plain browser. */
export async function appVersion(): Promise<string> {
  if (!isTauri) return '';
  const { getVersion } = await import('@tauri-apps/api/app');
  return getVersion().catch(() => '');
}

/** Opens a page in the browser. The native side only accepts pages of this app's repository. */
export async function openUrl(url: string): Promise<void> {
  if (isTauri) await invoke('open_url', { url }); else window.open(url, '_blank', 'noopener');
}

export interface OpenedFile { name: string; path: string | null; bytes: Uint8Array; }

export async function readPath(path: string): Promise<OpenedFile> {
  const buf = await invoke<ArrayBuffer>('read_file', { path });
  return { name: baseName(path), path, bytes: new Uint8Array(buf) };
}

export async function openDialog(): Promise<OpenedFile | null> {
  if (isTauri) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const p = await open({ multiple: false, directory: false, filters: [
      { name: 'JSON / saves', extensions: ['json', 'json5', 'jsonc', 'sav', 'save', 'dat', 'txt', 'es3', 'bin', 'gz', 'config', 'settings'] },
      { name: '*', extensions: ['*'] },
    ] });
    if (!p || Array.isArray(p)) return null;
    return readPath(p);
  }
  return new Promise((res) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return res(null);
      res({ name: f.name, path: null, bytes: new Uint8Array(await f.arrayBuffer()) });
    };
    inp.click();
  });
}

export async function saveToPath(path: string, bytes: Uint8Array, backup: boolean): Promise<string | null> {
  return invoke<string | null>('write_file', bytes, { headers: { path: encodeURIComponent(path), backup: backup ? '1' : '0' } });
}

export async function saveAsDialog(defaultName: string): Promise<string | null> {
  if (!isTauri) return null;
  const { save } = await import('@tauri-apps/plugin-dialog');
  return (await save({ defaultPath: defaultName })) ?? null;
}

export function webDownload(name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function startupPath(): Promise<string | null> {
  if (!isTauri) return null;
  return invoke<string | null>('startup_file');
}

export async function setTitle(t: string) {
  document.title = t;
  if (isTauri) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setTitle(t);
  }
}

export async function onNativeDrop(cb: (paths: string[]) => void, hover: (on: boolean) => void): Promise<() => void> {
  if (!isTauri) return () => {};
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  return getCurrentWebview().onDragDropEvent((e) => {
    const p = e.payload as { type: string; paths?: string[] };
    if (p.type === 'enter' || p.type === 'over') hover(true);
    else if (p.type === 'leave') hover(false);
    else if (p.type === 'drop') { hover(false); if (p.paths?.length) cb(p.paths); }
  });
}

export async function onCloseRequested(shouldBlock: () => boolean, ask: () => void): Promise<() => void> {
  if (!isTauri) {
    const h = (e: BeforeUnloadEvent) => { if (shouldBlock()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow().onCloseRequested((e) => {
    if (shouldBlock()) { e.preventDefault(); ask(); }
  });
}

export async function forceClose() {
  if (isTauri) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().destroy();
  } else window.close();
}

export async function copyText(s: string) {
  try { await navigator.clipboard.writeText(s); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = s; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
}

export const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem('jv.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem('jv.' + k, JSON.stringify(v)); } catch { /* ignore */ } },
};
