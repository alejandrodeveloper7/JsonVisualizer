import { useCallback, useEffect, useRef, useState } from 'react';
import { startHorizontalDrag } from './lib/drag';
import { core } from './lib/rpc';
import type { DocInfo, EditOp, Row, Issue } from './core/types';
import { LangCtx, translate } from './lib/i18n';
import { base, baseLang, onBaseChange, startCheck } from './lib/base';
import * as host from './lib/host';
import { jsonPath, PATH_FORMATS } from './lib/paths';
import { baseName, withExt } from './lib/format';
import { isContainer } from './core/parser';
import { useStoredState } from './hooks/useStoredState';
import { useRecentFiles } from './hooks/useRecentFiles';
import { useToast, makeCopier } from './hooks/useToast';
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts';
import { Icon, I } from './components/Icon';
import { StatusBar } from './components/StatusBar';
import { InfoBar } from './components/InfoBar';
import { Welcome } from './components/Welcome';
import { SearchBox } from './components/SearchBox';
import { describeCipher } from './lib/cipherText';
import { TreeView, TreeHandle } from './components/TreeView';
import { DetailPanel, DetailHandle } from './components/DetailPanel';
import { TableView } from './components/TableView';
import { TextView, TextHandle } from './components/TextView';
import { HexView, IssuesPanel, ContextMenu, MenuItem } from './components/Misc';
import { ConfirmModal } from './components/Modal';
import { SettingsModal, UpdateModal } from './components/BaseDialogs';

type View = 'tree' | 'table' | 'text' | 'hex';
type Theme = 'light' | 'dark';

const sysDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches;

export default function App() {
  const [lang, setLang] = useState(baseLang);
  const [newVersion, setNewVersion] = useState<string | null>(null);
  const [baseDialog, setBaseDialog] = useState<null | 'settings' | 'update'>(null);
  const [theme, setTheme] = useStoredState<Theme>('theme', () => (sysDark() ? 'dark' : 'light'));
  const t = useCallback((k: string, v?: Record<string, string | number>) => translate(lang, k, v), [lang]);

  const [info, setInfo] = useState<DocInfo | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<View>('tree');
  const [sel, setSel] = useState({ id: 0, idx: 0 });
  const [treeVer, setTreeVer] = useState(0);
  const [visCount, setVisCount] = useState(0);
  const [tableId, setTableId] = useState(-1);
  const [q, setQ] = useState('');
  const [sOpts, setSOpts] = useState({ keys: true, values: true, caseSensitive: false });
  const [results, setResults] = useState<{ q: string; ids: number[]; capped: boolean; cur: number } | null>(null);
  const [showIssues, setShowIssues] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [confirm, setConfirm] = useState<null | { title: string; message: string; actions: { label: string; kind?: 'primary' | 'danger'; run: () => void }[] }>(null);
  const [textDirty, setTextDirty] = useState(false);
  const [dragHover, setDragHover] = useState(false);
  const { recent, add: addRecent, remove: removeRecent } = useRecentFiles();
  const [panelW, setPanelW] = useStoredState<number>('panelW', () => 360);
  const { toast, show: showToast } = useToast();

  const tree = useRef<TreeHandle>(null);
  const detail = useRef<DetailHandle>(null);
  const textv = useRef<TextHandle>(null);
  const searchInp = useRef<HTMLInputElement>(null);
  const backedUp = useRef(new Set<string>());
  const dirtyRef = useRef(false);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  useEffect(() => {
    onBaseChange(name => { if (name === 'lang') setLang(baseLang()); if (name === 'updates') setNewVersion(base.found()); });
    startCheck.then(setNewVersion);
  }, []);

  const dirty = !!info?.dirty;
  dirtyRef.current = dirty;

  useEffect(() => {
    host.setTitle(info ? `${dirty ? '● ' : ''}${info.name} — Json Visualizer` : 'Json Visualizer');
  }, [info?.name, dirty]);

  const applyInfo = useCallback((ni: DocInfo) => {
    setInfo(ni);
    setVisCount(ni.visCount);
    setTreeVer(v => v + 1);
  }, []);

  /** The tree's visible rows changed: new count, redraw. */
  const treeChanged = useCallback((vis?: number) => {
    if (vis !== undefined) setVisCount(vis);
    setTreeVer(v => v + 1);
  }, []);

  /** "Unsaved changes" dialog: Cancel, Discard and any extra actions. */
  const askUnsaved = useCallback((onDiscard: () => void, extra: { label: string; kind?: 'primary' | 'danger'; run: () => void }[] = []) => {
    setConfirm({
      title: t('unsaved_title'), message: t('unsaved_msg', { n: info?.name ?? '' }),
      actions: [
        { label: t('cancel'), run: () => setConfirm(null) },
        { label: t('discard'), kind: 'danger', run: onDiscard },
        ...extra,
      ],
    });
  }, [t, info?.name]);

  // ---------- open / save ----------

  const guardDirty = useCallback((then: () => void) => {
    if (!dirtyRef.current) { then(); return; }
    askUnsaved(() => { setConfirm(null); then(); });
  }, [askUnsaved]);

  /** A newly opened (or just decrypted) document: reset selection, search and view. */
  const [editSchema, setEditSchema] = useState(false);
  const showDoc = useCallback((ni: DocInfo) => {
    setResults(null); setQ('');
    setSel({ id: 0, idx: 0 });
    setTableId(-1);
    applyInfo(ni);
    setView(ni.kind !== 'json' ? 'hex' : ni.error ? 'text' : 'tree');
    setShowIssues(!!ni.error);
    setTimeout(() => tree.current?.focus(), 50);
  }, [applyInfo]);

  const loadFile = useCallback(async (f: host.OpenedFile) => {
    setLoading(true);
    setEditSchema(false);
    try {
      const ni = await core.open(f.name, f.bytes);
      setPath(f.path);
      showDoc(ni);
      if (f.path) addRecent(f.path);
    } catch (e) {
      showToast(t('open_failed', { e: String((e as Error).message || e) }));
    } finally { setLoading(false); }
  }, [showDoc, showToast, t, addRecent]);

  const onUnlocked = useCallback((ni: DocInfo) => {
    showDoc(ni);
    if (ni.cipher) showToast(t(ni.readOnly ? 'unlock_ok_ro' : 'unlock_ok', { m: describeCipher(ni.cipher, t) }));
  }, [showDoc, showToast, t]);

  /** Back to the hex view of a file read with a schema, to change the schema. */
  const changeSchema = useCallback(async () => {
    const ni = await core.reopen();
    if (ni) { setEditSchema(true); showDoc(ni); }
  }, [showDoc]);

  const openPath = useCallback((p: string) => guardDirty(async () => {
    try { await loadFile(await host.readPath(p)); }
    catch (e) {
      showToast(t('open_failed', { e: String(e) }));
      removeRecent(p);
    }
  }), [guardDirty, loadFile, showToast, t, removeRecent]);

  const openDialog = useCallback(() => guardDirty(async () => {
    const f = await host.openDialog();
    if (f) await loadFile(f);
  }), [guardDirty, loadFile]);

  /** Saves in the file's own format; a read-only format (BinaryFormatter) is exported as plain JSON instead. */
  const doSave = useCallback(async (asNew: boolean) => {
    if (!info || info.kind !== 'json') return;
    const plain = !!info.readOnly;
    try {
      const bytes = await core.output(plain);
      if (!host.isTauri) {
        const name = plain ? withExt(info.name, '.json') : info.name;
        host.webDownload(name, bytes);
        if (!plain) applyInfo(await core.markSaved());
        showToast(t('web_download', { n: name }));
        return;
      }
      let target = plain ? null : path;
      if (asNew || !target) {
        target = await host.saveAsDialog(plain ? withExt(path ?? info.name, '.json') : path ?? info.name);
        if (!target) return;
      }
      if (plain) { await host.saveToPath(target, bytes, false); showToast(t('exported', { n: baseName(target) })); return; }
      const wantBackup = !asNew && !backedUp.current.has(target);
      const bak = await host.saveToPath(target, bytes, wantBackup);
      if (wantBackup) backedUp.current.add(target);
      if (target !== path) { setPath(target); addRecent(target); }
      applyInfo(await core.markSaved());
      showToast(bak ? t('saved_backup', { b: baseName(bak) }) : t('saved_ok'));
    } catch (e) {
      // binary formats refuse to save some JSON (syntax error, bad Base64…): explain which
      const msg = String((e as Error)?.message || e);
      const m = /err_codec_([a-z]+)(?::([^\n]*))?/.exec(msg);
      showToast(t('save_failed', { e: m ? t('err_codec_' + m[1], { l: m[2] || '' }) : msg }));
    }
  }, [info, path, applyInfo, showToast, t, addRecent]);

  // startup file, native drag & drop, close guard
  useEffect(() => {
    host.startupPath().then(p => { if (p) openPath(p); });
  }, []);
  useEffect(() => {
    let un: (() => void) | undefined;
    host.onNativeDrop((paths) => openPath(paths[0]), setDragHover).then(u => { un = u; });
    return () => un?.();
  }, [openPath]);
  useEffect(() => {
    let un: (() => void) | undefined;
    host.onCloseRequested(() => dirtyRef.current, () => askUnsaved(
      () => { dirtyRef.current = false; host.forceClose(); },
      [{ label: t('save'), kind: 'primary', run: async () => { setConfirm(null); await doSave(false); if (!dirtyRef.current) host.forceClose(); } }],
    )).then(u => { un = u; });
    return () => un?.();
  }, [t, askUnsaved, doSave]);

  // ---------- selection & navigation ----------

  const select = useCallback((id: number, idx: number) => setSel({ id, idx }), []);

  const goTo = useCallback(async (id: number, center = true) => {
    const r = await core.reveal(id);
    treeChanged(r.vis);
    setSel({ id, idx: r.i });
    setView(v => (v === 'tree' ? v : 'tree'));
    setTimeout(() => { tree.current?.scrollToIndex(r.i, center ? 'center' : 'auto'); }, 20);
  }, [treeChanged]);

  const toggle = useCallback(async (id: number, open?: boolean) => {
    treeChanged(await core.toggle(id, open));
    const i = await core.indexOf(sel.id);
    if (i >= 0) setSel(s => ({ ...s, idx: i }));
  }, [sel.id, treeChanged]);

  const followRef = useCallback(async (r: string) => {
    const id = await core.resolveRef(r);
    if (id < 0) showToast(t('ref_missing', { r })); else goTo(id);
  }, [goTo, showToast, t]);

  const openTable = useCallback((id: number) => { setTableId(id); setView('table'); }, []);

  // ---------- editing ----------

  const edit = useCallback(async (op: EditOp): Promise<string | null> => {
    const r = await core.apply(op);
    if (!r.ok) return t(r.error || 'err_cannot_edit');
    applyInfo(r.info);
    if (results) setResults(null);
    if (r.select !== undefined) {
      const i = await core.indexOf(r.select);
      setSel({ id: r.select, idx: i });
    } else {
      const i = await core.indexOf(sel.id);
      setSel(s => ({ id: i >= 0 ? s.id : 0, idx: i >= 0 ? i : 0 }));
    }
    return null;
  }, [applyInfo, results, sel.id, t]);

  const del = useCallback(async (id: number) => {
    if (id <= 0) return;
    const e = await edit({ op: 'delete', id });
    if (e) showToast(e);
  }, [edit, showToast]);

  /** Runs an undo or a redo and keeps the selection if the node still exists. */
  const history = useCallback(async (step: () => Promise<DocInfo>) => {
    applyInfo(await step());
    const i = await core.indexOf(sel.id);
    setSel(s => ({ id: i >= 0 ? s.id : 0, idx: Math.max(0, i) }));
  }, [applyInfo, sel.id]);
  const undo = useCallback(() => { if (info?.canUndo) history(core.undo); }, [info, history]);
  const redo = useCallback(() => { if (info?.canRedo) history(core.redo); }, [info, history]);

  const format = useCallback(async (min: boolean) => {
    const hadComments = info?.issues.some(i => i.code === 'w_comment');
    const e = await edit(min ? { op: 'minify' } : { op: 'format' });
    if (e) showToast(e); else if (hadComments) showToast(t('format_comments'));
  }, [edit, info, showToast, t]);

  const applyText = useCallback(async (text: string) => {
    const r = await core.apply({ op: 'replaceText', text });
    if (r.ok) {
      applyInfo(r.info); setSel({ id: 0, idx: 0 }); setResults(null);
      if (!r.info.error) setView('tree');
      setShowIssues(!!r.info.error);
    }
  }, [applyInfo]);

  // ---------- search ----------

  const runSearch = useCallback(async (dir: 1 | -1 = 1) => {
    if (!info || info.kind !== 'json') return;
    if (!q) { setResults(null); await core.search('', sOpts); treeChanged(); return; }
    let rs = results;
    if (!rs || rs.q !== q + JSON.stringify(sOpts)) {
      const r = await core.search(q, sOpts);
      // start from the current selection
      let cur = r.ids.findIndex(id => id >= sel.id);
      if (cur < 0) cur = 0;
      rs = { q: q + JSON.stringify(sOpts), ids: r.ids, capped: r.capped, cur };
      treeChanged();
    } else if (rs.ids.length) {
      rs = { ...rs, cur: (rs.cur + dir + rs.ids.length) % rs.ids.length };
    }
    setResults(rs);
    if (rs.ids.length) goTo(rs.ids[rs.cur]);
  }, [info, q, sOpts, results, sel.id, goTo, treeChanged]);

  const clearSearch = useCallback(() => {
    setQ(''); setResults(null);
    core.search('', sOpts).then(() => treeChanged());
    tree.current?.focus();
  }, [sOpts, treeChanged]);

  useEffect(() => { if (results && results.q !== q + JSON.stringify(sOpts)) setResults(null); }, [q, sOpts]);

  // ---------- context menu ----------

  const rowMenu = useCallback(async (e: React.MouseEvent, r: Row, idx: number) => {
    setSel({ id: r.id, idx });
    const d = await core.detail(r.id);
    if (!d) return;
    const isCont = isContainer(r.t);
    const cp = makeCopier(showToast, t('copied'));
    const items: MenuItem[] = [
      ...PATH_FORMATS.map(f => ({ label: t(f.menuKey), run: () => cp(f.fn(d.path)) })),
      { sep: true },
      { label: t('m_copy_value'), run: async () => { if (!isCont) cp(d.value ?? ''); else { const s = await core.raw(r.id); if (s !== null) cp(s); } } },
      { label: t('m_copy_json'), run: async () => { const s = await core.pretty(r.id); if (s !== null) cp(s); else showToast(t('big_value')); } },
    ];
    if (isCont) {
      items.push({ sep: true },
        { label: t('m_expand_all'), run: async () => { const x = await core.expandAll(r.id, true); if (!x.ok) showToast(t('m_too_big')); treeChanged(x.vis); } },
        { label: t('m_collapse_all'), run: async () => { const x = await core.expandAll(r.id, false); treeChanged(x.vis); const i = await core.indexOf(r.id); setSel({ id: r.id, idx: Math.max(0, i) }); } });
      if (r.tb) items.push({ label: t('view_table'), run: () => openTable(r.id) });
    }
    if (info?.editable) {
      items.push({ sep: true });
      if (r.k !== null) items.push({ label: t('rename'), hint: 'F2', run: () => detail.current?.focusKey() });
      if (r.id > 0) items.push({ label: t('delete'), hint: 'Supr', danger: true, run: () => del(r.id) });
    }
    setMenu({ x: e.clientX, y: e.clientY, items });
  }, [info, t, showToast, openTable, del, treeChanged]);

  // ---------- keyboard ----------

  const treeKey = useCallback(async (e: React.KeyboardEvent, rowAt: (i: number) => Promise<Row | null>) => {
    const k = e.key;
    const cur = await rowAt(sel.idx);
    const move = async (i: number) => {
      i = Math.max(0, Math.min(visCount - 1, i));
      const r = await rowAt(i);
      if (r) { setSel({ id: r.id, idx: i }); tree.current?.scrollToIndex(i); }
    };
    if (k === 'ArrowDown') { e.preventDefault(); move(sel.idx + 1); }
    else if (k === 'ArrowUp') { e.preventDefault(); move(sel.idx - 1); }
    else if (k === 'PageDown') { e.preventDefault(); move(sel.idx + 20); }
    else if (k === 'PageUp') { e.preventDefault(); move(sel.idx - 20); }
    else if (k === 'Home') { e.preventDefault(); move(0); }
    else if (k === 'End') { e.preventDefault(); move(visCount - 1); }
    else if (k === 'ArrowRight' && cur) {
      e.preventDefault();
      if (isContainer(cur.t) && !cur.x && cur.n) toggle(cur.id, true);
      else move(sel.idx + 1);
    } else if (k === 'ArrowLeft' && cur) {
      e.preventDefault();
      if (isContainer(cur.t) && cur.x) toggle(cur.id, false);
      else { const p = await core.parent(cur.id); if (p >= 0) { const i = await core.indexOf(p); setSel({ id: p, idx: i }); tree.current?.scrollToIndex(i); } }
    } else if (k === 'Enter' && cur) { e.preventDefault(); if (isContainer(cur.t)) toggle(cur.id); else detail.current?.focusValue(); }
    else if (k === ' ' && cur && isContainer(cur.t)) { e.preventDefault(); toggle(cur.id); }
    else if (k === 'F2') { e.preventDefault(); detail.current?.focusKey(); }
    else if (k === 'Delete' && cur && info?.editable) { e.preventDefault(); del(cur.id); }
    else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'c' && cur) {
      e.preventDefault();
      const d = await core.detail(cur.id);
      if (d) { const s = e.shiftKey ? jsonPath(d.path) : isContainer(cur.t) ? (await core.pretty(cur.id)) ?? '' : d.value ?? ''; await host.copyText(s); showToast(t('copied')); }
    }
  }, [sel, visCount, toggle, info, del, showToast, t]);

  const focusSearch = useCallback(() => { searchInp.current?.focus(); searchInp.current?.select(); }, []);
  useGlobalShortcuts({ open: openDialog, save: doSave, find: focusSearch, findNext: runSearch, undo, redo });

  // ---------- web drag & drop (dev / browser) ----------
  const webDrop = host.isTauri ? {} : {
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setDragHover(true); },
    onDragLeave: (e: React.DragEvent) => { if (e.currentTarget === e.target) setDragHover(false); },
    onDrop: async (e: React.DragEvent) => {
      e.preventDefault(); setDragHover(false);
      const f = e.dataTransfer.files[0];
      if (f) guardDirty(async () => loadFile({ name: f.name, path: null, bytes: new Uint8Array(await f.arrayBuffer()) }));
    },
  };

  const gotoIssue = useCallback((is: Issue) => {
    setView('text');
    setTimeout(() => textv.current?.gotoLine(is.line), 60);
  }, []);

  const startPanelResize = (e: React.MouseEvent) => {
    const w0 = panelW;
    startHorizontalDrag(e, dx => setPanelW(Math.max(260, Math.min(720, w0 - dx))));
  };

  const isJson = info?.kind === 'json';

  return (
    <LangCtx.Provider value={lang}>
      <div className={'app' + (dragHover ? ' drag' : '')} {...webDrop}>
        <header className="toolbar">
          <div className="brand"><span className="logo">{'{ }'}</span><span>Json Visualizer</span></div>
          <div className="tgroup">
            <button className="tbtn" onClick={openDialog} title={t('open') + ' (Ctrl+O)'}><Icon d={I.open} /><span>{t('open')}</span></button>
            {info?.readOnly
              ? <button className="tbtn" onClick={() => doSave(true)} title={t('export_json_hint')}><Icon d={I.saveAs} /><span>{t('export_json')}</span></button>
              : <button className="tbtn" onClick={() => doSave(false)} disabled={!isJson || (!dirty && !!path)} title={t('save') + ' (Ctrl+S)'}><Icon d={I.save} /><span>{t('save')}</span></button>}
            {host.isTauri && !info?.readOnly && <button className="tbtn icon" onClick={() => doSave(true)} disabled={!isJson} title={t('save_as') + ' (Ctrl+Shift+S)'}><Icon d={I.saveAs} /></button>}
          </div>
          <div className="tgroup">
            <button className="tbtn icon" onClick={undo} disabled={!info?.canUndo} title={t('undo') + ' (Ctrl+Z)'}><Icon d={I.undo} /></button>
            <button className="tbtn icon" onClick={redo} disabled={!info?.canRedo} title={t('redo') + ' (Ctrl+Y)'}><Icon d={I.redo} /></button>
          </div>
          <div className="tgroup">
            <button className="tbtn icon" onClick={() => format(false)} disabled={!info?.editable} title={t('format')}><Icon d={I.format} /></button>
            <button className="tbtn icon" onClick={() => format(true)} disabled={!info?.editable} title={t('minify')}><Icon d={I.minify} /></button>
          </div>
          {info && (
            <nav className="tabs" role="tablist">
              {isJson ? (['tree', 'table', 'text'] as View[]).map(v => (
                <button key={v} role="tab" aria-selected={view === v} className={'tab' + (view === v ? ' on' : '')}
                  onClick={() => { if (v === 'table' && tableId < 0) core.detail(sel.id).then(d => { if (d?.tb) setTableId(d.id); }); setView(v); }}>{t(v)}{v === 'text' && textDirty ? ' •' : ''}</button>
              )) : <button className="tab on">{t('hex')}</button>}
            </nav>
          )}
          <div className="spacer" />
          {isJson && (
            <SearchBox ref={searchInp} q={q} opts={sOpts} results={results} onQuery={setQ} onOpts={setSOpts}
              onFind={runSearch} onClear={clearSearch} />
          )}
          <div className="tgroup">
            <button className="tbtn icon" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title={theme === 'dark' ? t('theme_light') : t('theme_dark')}><Icon d={theme === 'dark' ? I.sun : I.moon} /></button>
            <button className="tbtn icon" onClick={() => setBaseDialog('settings')} title={base.t('base.settings')}><Icon d={I.settings} /></button>
            {newVersion && <button className="btn small primary" onClick={() => setBaseDialog('update')}>{base.t('base.foundShort', newVersion)}</button>}
          </div>
        </header>

        {info && <InfoBar info={info} onToggleIssues={() => setShowIssues(x => !x)} onChangeSchema={changeSchema}
          onMacKey={(ni) => { showDoc(ni); showToast(t('mac_key_ok')); }} onMacKeyFailed={() => showToast(t('mac_key_failed'))} />}
        {info?.error && view === 'tree' && <div className="banner bad">{t('partial_tree', { l: info.error.line })} <button className="btn small" onClick={() => gotoIssue(info.error!)}>{t('goto')}</button></div>}

        <main className="main">
          {!info && <Welcome loading={loading} recent={recent} onOpen={openDialog} onOpenPath={openPath} />}
          {info && (
            <>
              <div className="view">
                {view === 'tree' && isJson && (
                  <TreeView ref={tree} visCount={visCount} treeVer={treeVer} selected={sel.id} selIndex={sel.idx}
                    query={results ? q : ''} caseSensitive={sOpts.caseSensitive}
                    onSelect={select} onToggle={toggle} onContext={rowMenu} onKey={treeKey} onRef={followRef} onTable={openTable} />
                )}
                {view === 'table' && isJson && (
                  <TableView tableId={tableId} version={info.version} selected={sel.id} editable={info.editable}
                    onSelect={(id) => setSel(s => ({ id, idx: s.idx }))} onOpenInTree={goTo} onEdit={edit} />
                )}
                {view === 'text' && isJson && <TextView ref={textv} info={info} onApplyText={applyText} onDirty={setTextDirty} />}
                {view === 'hex' && <HexView info={info} onUnlocked={onUnlocked} editSchema={editSchema} />}
                {loading && <div className="loading-overlay">{t('loading')}</div>}
              </div>
              {isJson && view !== 'text' && (
                <>
                  <div className="vsplit" onMouseDown={startPanelResize} />
                  <aside className="side" style={{ width: panelW }}>
                    <DetailPanel ref={detail} id={sel.id} info={info} onEdit={edit} onNavigate={goTo} onToast={showToast}
                      onTable={openTable} onDelete={del} onRef={followRef} />
                  </aside>
                </>
              )}
            </>
          )}
          {dragHover && <div className="drop-overlay"><div>{t('drop_here')}</div></div>}
        </main>

        {info && showIssues && isJson && (info.issues.length > 0) && <IssuesPanel info={info} onGoto={gotoIssue} onClose={() => setShowIssues(false)} />}

        {info && <StatusBar info={info} path={path} />}

        {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
        {confirm && <ConfirmModal title={confirm.title} message={confirm.message} actions={confirm.actions} onClose={() => setConfirm(null)} />}
        {baseDialog === 'settings' && <SettingsModal onFound={setNewVersion} onClose={() => setBaseDialog(null)} />}
        {baseDialog === 'update' && newVersion && <UpdateModal version={newVersion} onSkip={() => setNewVersion(null)} onFailed={showToast} onClose={() => setBaseDialog(null)} />}
        {toast && <div className="toast">{toast}</div>}
      </div>
    </LangCtx.Provider>
  );
}
