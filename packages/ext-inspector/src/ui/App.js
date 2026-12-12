'use strict';

const { useState, useEffect, useMemo, useRef, useCallback } = require('preact/hooks');
const { html } = require('./html');
const { ComponentsTab } = require('./ComponentsTab');
const { DataTab } = require('./DataTab');
const { EventsTab } = require('./EventsTab');
const { NetworkTab } = require('./NetworkTab');
const { AppTab } = require('./AppTab');
const { PerfTab } = require('./PerfTab');
const { resolveTheme } = require('./model');

const STORE_PREFIX = 'ext-inspector:';
const TABS = [['components', 'Components'], ['data', 'Data'], ['network', 'Network'], ['events', 'Events'], ['app', 'App'], ['perf', 'Perf']];

// Per-browser UI preferences (panel open, width...). Storage may be unavailable.
function useStored(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = window.localStorage.getItem(STORE_PREFIX + key);
      return raw == null ? initial : JSON.parse(raw);
    } catch (e) { return initial; }
  });
  const set = useCallback(v => {
    setValue(v);
    try { window.localStorage.setItem(STORE_PREFIX + key, JSON.stringify(v)); } catch (e) { /* ignore */ }
  }, [key]);
  return [value, set];
}

function isHotkey(e) {
  return (e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'E' || e.key === 'e' || e.code === 'KeyE');
}

// Follows the OS light/dark setting live.
function useSystemDark(win) {
  const query = win && win.matchMedia ? win.matchMedia('(prefers-color-scheme: dark)') : null;
  const [dark, setDark] = useState(!!(query && query.matches));
  useEffect(() => {
    if (!query) { return undefined; }
    const on = e => setDark(e.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, [query && query.media]);
  return dark;
}

// mode: 'overlay' (docked in the page, with launcher + hotkey) or 'panel'
// (fills its own document, e.g. the DevTools extension panel).
function App({ client, win, host, mode }) {
  const isPanel = mode === 'panel';
  const [storedOpen, setOpen] = useStored('open', false);
  const open = isPanel || storedOpen;
  const [width, setWidth] = useStored('width', 460);
  const [showInternal, setShowInternal] = useStored('internal', false);
  const [tab, setTab] = useStored('tab', 'components');
  const [theme, setTheme] = useStored('theme', 'system'); // system | light | dark | app
  const systemDark = useSystemDark(win);
  const [appTheme, setAppTheme] = useState(null);
  const [env, setEnv] = useState(null);
  const [tree, setTree] = useState({ roots: [], total: 0 });
  const [selectedId, setSelectedId] = useState(null);
  const [storeRef, setStoreRef] = useState(null);
  const [picking, setPicking] = useState(false);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const notify = useCallback((text, kind) => {
    setToast({ text, kind });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  // ---- data -------------------------------------------------------------------
  const loadTree = useCallback(() => client.request('tree.get').then(setTree), [client]);
  useEffect(() => { client.request('hello').then(setEnv); loadTree(); }, [client, loadTree]);
  useEffect(() => client.on('tree.changed', () => loadTree()), [client, loadTree]);

  // ---- navigation shared by all tabs -------------------------------------------
  const hover = useCallback(id => { client.request('highlight', { id: id == null ? null : id }).catch(() => {}); }, [client]);
  const select = useCallback(id => {
    hover(null); // the hovered row/link is usually re-rendered away, so no mouseleave follows
    setSelectedId(id);
    setTab('components');
    if (id != null) { client.request('component.inspect', { id }).catch(() => {}); }
  }, [client, hover, setTab]);
  const openStore = useCallback(ref => { hover(null); setStoreRef(ref); setTab('data'); }, [hover, setTab]);
  const nav = useMemo(() => ({ select, hover, openStore }), [select, hover, openStore]);

  const openSource = useCallback(({ className, member }) => {
    client.request('source.locate', { className, member }).then(loc => {
      if (!loc.found) { notify(loc.reason, 'warn'); return; }
      const where = `${loc.path.split('/').pop()}:${loc.line}`;
      return client.request('source.open', { path: loc.path, line: loc.line, column: loc.column }).then(r => {
        if (r.opened) {
          notify(`Opened ${where}${member && !loc.memberFound ? ` (${member} not found, showing class)` : ''}`);
        } else {
          notify(`Editor not reachable (${r.reason}) — link logged to the browser console: ${where}`, 'warn');
        }
      });
    }).catch(e => notify(e.message, 'warn'));
  }, [client, notify]);

  // Opens a known file:line (origins, stack frames) in the editor.
  const openFile = useCallback(({ path, line, column }) => {
    const where = `${String(path).split('/').pop()}:${line}`;
    client.request('source.open', { path, line, column }).then(r => notify(r.opened ? `Opened ${where}` : `Editor not reachable (${r.reason}) — link logged to the browser console: ${where}`, r.opened ? null : 'warn'),
      e => notify(e.message, 'warn'));
  }, [client, notify]);

  const api = useMemo(() => ({ client, nav, openSource, openFile, notify }), [client, nav, openSource, openFile, notify]);

  // ---- theme -------------------------------------------------------------------
  // "App" follows the running app's Ext theme; re-read it when chosen or reopened.
  useEffect(() => {
    if (theme !== 'app' || !open) { return; }
    client.request('theme.get').then(t => setAppTheme(t), () => setAppTheme(null));
  }, [client, theme, open]);
  const themeView = resolveTheme(theme, systemDark, appTheme);

  // ---- picker (drawn by the agent in the page) ----------------------------------
  useEffect(() => client.on('pick.done', p => { setPicking(false); select(p.id); if (!isPanel) { setOpen(true); } }), [client, select, isPanel, setOpen]);
  useEffect(() => client.on('pick.cancel', () => setPicking(false)), [client]);
  const togglePick = () => {
    hover(null);
    client.request(picking ? 'pick.stop' : 'pick.start').then(() => setPicking(!picking));
  };

  // ---- hotkey & key isolation (overlay only) --------------------------------------
  useEffect(() => {
    if (isPanel) { return undefined; }
    const onKey = e => { if (isHotkey(e)) { e.preventDefault(); setOpen(!storedOpen); } };
    win.addEventListener('keydown', onKey, true);
    return () => win.removeEventListener('keydown', onKey, true);
  }, [win, storedOpen, setOpen, isPanel]);

  useEffect(() => {
    if (isPanel || !host) { return undefined; }
    // Keystrokes typed into the inspector must not reach Ext's key handling.
    const stop = e => { if (!isHotkey(e)) { e.stopPropagation(); } };
    const types = ['keydown', 'keyup', 'keypress'];
    types.forEach(t => host.addEventListener(t, stop));
    return () => types.forEach(t => host.removeEventListener(t, stop));
  }, [host, isPanel]);

  const close = () => {
    if (picking) { client.request('pick.stop'); setPicking(false); }
    hover(null);
    setOpen(false);
  };

  const startResize = e => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const move = ev => setWidth(Math.max(320, Math.min(win.innerWidth - 80, startW + (startX - ev.clientX))));
    const up = () => { win.removeEventListener('pointermove', move, true); win.removeEventListener('pointerup', up, true); };
    win.addEventListener('pointermove', move, true);
    win.addEventListener('pointerup', up, true);
  };

  // ---- render -------------------------------------------------------------------------
  const e = env && env.ext;
  const envText = e ? `Ext ${e.version} · ${e.toolkit}${e.profile ? ' · ' + e.profile : ''}` : 'connecting…';

  return html`<div class=${'xi' + (isPanel ? ' as-panel' : '') + themeView.cls} style=${themeView.style}>
    ${!open && html`<button class="launcher" title="Ext Inspector (Ctrl+Shift+E)" onClick=${() => setOpen(true)}>
      <span>⚙ Ext</span>${tree.total > 0 && html`<span class="mono">${tree.total}</span>`}</button>`}
    ${open && html`<div class="panel" style=${isPanel ? null : { width: width + 'px' }} onMouseLeave=${() => hover(null)}>
      ${!isPanel && html`<div class="resize" onPointerDown=${startResize}></div>`}
      <div class="bar">
        <span class="title">Ext Inspector</span>
        <span class="env" title=${envText}>${envText}</span>
        <button class=${picking ? 'on' : ''} title="Pick a component on the page" onClick=${togglePick}>⌖</button>
        <button class=${showInternal ? 'on' : ''} title="Show framework-internal widgets" onClick=${() => setShowInternal(!showInternal)}>internal</button>
        <select class="theme-select" title=${themeView.title} value=${theme} onChange=${e => setTheme(e.currentTarget.value)}>
          <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option><option value="app">App</option>
        </select>
        ${!isPanel && html`<button title="Close (Ctrl+Shift+E)" onClick=${close}>✕</button>`}
      </div>
      ${e && e.warnings.length > 0 && html`<div class="warn">${e.warnings.join('; ')}</div>`}
      <div class="tabs">${TABS.map(([key, label]) => html`
        <button key=${key} class=${'tab' + (tab === key ? ' on' : '')} onClick=${() => setTab(key)}>${label}</button>`)}</div>
      <div class="tab-wrap" style=${{ display: tab === 'components' ? 'flex' : 'none' }}>
        <${ComponentsTab} api=${api} tree=${tree} selectedId=${selectedId} showInternal=${showInternal} active=${tab === 'components'} />
      </div>
      <div class="tab-wrap" style=${{ display: tab === 'data' ? 'flex' : 'none' }}>
        <${DataTab} api=${api} active=${tab === 'data'} storeRef=${storeRef} setStoreRef=${setStoreRef} />
      </div>
      <div class="tab-wrap" style=${{ display: tab === 'network' ? 'flex' : 'none' }}>
        <${NetworkTab} api=${api} />
      </div>
      <div class="tab-wrap" style=${{ display: tab === 'events' ? 'flex' : 'none' }}>
        <${EventsTab} api=${api} />
      </div>
      <div class="tab-wrap" style=${{ display: tab === 'app' ? 'flex' : 'none' }}>
        <${AppTab} api=${api} active=${open && tab === 'app'} />
      </div>
      <div class="tab-wrap" style=${{ display: tab === 'perf' ? 'flex' : 'none' }}>
        <${PerfTab} api=${api} active=${open && tab === 'perf'} />
      </div>
      ${toast && html`<div class=${'toast' + (toast.kind === 'warn' ? ' warn' : '')}>${toast.text}</div>`}
    </div>`}
  </div>`;
}

module.exports = { App };
