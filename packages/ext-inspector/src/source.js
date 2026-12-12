'use strict';

// Maps classes to their source files and finds the line where a class (or one
// of its members) is defined, so frontends can open it in the developer's editor.
//
// Paths come from the Sencha Cmd development manifest (Ext.manifest.loadOrder,
// generated into generatedFiles/<profile>.json), falling back to the Loader's
// path rules. Both are relative to the app root, which is what the dev server
// serves and what the open-in-editor middleware resolves against.

const OPEN_ENDPOINT = '/__ext-inspector/open-in-editor';
const SAVE_ENDPOINT = '/__ext-inspector/save-property';

function classPath(Ext, className) {
  if (!className) { return null; }
  try {
    const m = Ext.manifest;
    const entry = m && m.classes && m.classes[className];
    if (entry && m.loadOrder && entry.idx != null && m.loadOrder[entry.idx] && m.loadOrder[entry.idx].path) {
      return m.loadOrder[entry.idx].path;
    }
  } catch (e) { /* fall through */ }
  try {
    if (Ext.Loader && typeof Ext.Loader.getPath === 'function') {
      const p = Ext.Loader.getPath(className);
      if (p) { return String(p).split('?')[0]; }
    }
  } catch (e) { /* ignore */ }
  return null;
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function lineCol(text, index) {
  const before = text.slice(0, index);
  const line = before.split('\n').length;
  return { line, column: index - before.lastIndexOf('\n') };
}

// Line/column of `Ext.define('Name'` and, optionally, of `member:` after it.
function findInSource(text, className, member) {
  const def = new RegExp(`Ext\\.define\\(\\s*(['"])${escapeRe(className)}\\1`).exec(text);
  if (!def) { return null; }
  if (!member) { return lineCol(text, def.index); }
  // Next Ext.define in the same file (rare) bounds the search.
  const rest = text.slice(def.index + def[0].length);
  const nextDef = rest.search(/Ext\.define\(/);
  const scope = nextDef === -1 ? rest : rest.slice(0, nextDef);
  const m = new RegExp(`(^|[\\s,{])(['"]?)${escapeRe(member)}\\2\\s*:`, 'm').exec(scope);
  if (!m) { return lineCol(text, def.index); }
  const at = def.index + def[0].length + m.index + m[1].length;
  return Object.assign(lineCol(text, at), { member });
}

function createSourceLocator({ Ext, win }) {
  const cache = new Map(); // path -> Promise<string|null>

  function fetchText(path) {
    if (!cache.has(path)) {
      const f = win && win.fetch;
      cache.set(path, !f ? Promise.resolve(null)
        : f.call(win, path, { cache: 'no-store' }).then(r => (r.ok ? r.text() : null), () => null));
      // Sources change while developing; don't keep them for long.
      setTimeout(() => cache.delete(path), 5000);
    }
    return cache.get(path);
  }

  async function locate({ className, member }) {
    const path = classPath(Ext, className);
    if (!path) { return { found: false, reason: `No source path known for ${className}` }; }
    const text = await fetchText(path);
    if (text == null) { return { found: false, path, reason: `Could not load ${path}` }; }
    const pos = findInSource(text, className, member);
    if (!pos) { return { found: false, path, reason: `Ext.define('${className}') not found in ${path}` }; }
    return Object.assign({ found: true, path, className }, pos, { memberFound: !member || pos.member === member });
  }

  // Asks the dev server to open the file in the developer's editor. Falls back
  // to a console link (DevTools turns "url:line" into a link to the Sources panel).
  async function open({ path, line, column }) {
    const url = new URL(path, win.location.href).href;
    try {
      const res = await win.fetch(OPEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Ext-Inspector': '1' },
        body: JSON.stringify({ file: path, line: line || 1, column: column || 1 })
      });
      if (res.ok) { return { opened: true, via: 'editor' }; }
      const reason = await res.text().catch(() => res.statusText);
      win.console.info(`[ext-inspector] ${url}:${line || 1}:${column || 1}`);
      return { opened: false, via: 'console', reason: `${res.status} ${reason}`.trim() };
    } catch (e) {
      win.console.info(`[ext-inspector] ${url}:${line || 1}:${column || 1}`);
      return { opened: false, via: 'console', reason: String(e && e.message || e) };
    }
  }

  // "Save to source" through the dev server (see src/server/savesource.js).
  async function save(body) {
    let res;
    try {
      res = await win.fetch(SAVE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Ext-Inspector': '1' },
        body: JSON.stringify(body)
      });
    } catch (e) {
      throw new Error('The dev server could not be reached.');
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* not JSON: endpoint missing */ }
    if (!data) {
      throw new Error('Saving needs the inspector endpoint on the dev server; restart npm start (generated apps from ext-gen 8.1+ include it).');
    }
    if (!res.ok) { throw new Error(data.error || `Save failed (${res.status})`); }
    cache.delete(body.file); // the next lookup must see the new text
    return data;
  }

  return { locate, open, save, fetchText, classPath: name => classPath(Ext, name) };
}

module.exports = { createSourceLocator, findInSource, classPath, OPEN_ENDPOINT };
