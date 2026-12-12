'use strict';

const { parentOf, safe, isAlive, idOf } = require('./tree');

// "Where does this component come from?"
//  - declared: the `items: [{ ... }]` entry that declares it, found by searching
//    the source of its nearest app-class ancestors for its reference / itemId /
//    xtype (+ label). Always available, no recording needed.
//  - created: the runtime call site that created it (Ext.create / add() in a
//    controller, ...), from a stack captured at registration. Opt-in.

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function lineCol(text, index) {
  const before = text.slice(0, index);
  return { line: before.split('\n').length, column: index - before.lastIndexOf('\n') };
}

function isAppClass(name) {
  return !!name && !/^Ext\./.test(name) && !/\.\$application$/.test(name);
}

function appClassChain(c) {
  const out = [];
  let cls = c && c.self;
  const seen = new Set();
  while (cls && !seen.has(cls)) {
    seen.add(cls);
    if (isAppClass(cls.$className)) { out.push(cls.$className); }
    cls = cls.superclass && cls.superclass.self;
  }
  return out;
}

// Distinguishing keys of a component, most specific first.
function keysOf(c) {
  const id = idOf(c);
  const reference = safe(() => (typeof c.getReference === 'function' ? c.getReference() : c.reference), null);
  const itemId = safe(() => (typeof c.getItemId === 'function' ? c.getItemId() : c.itemId), null);
  const label = safe(() => {
    for (const v of [c.title, c.text, c.fieldLabel, typeof c.getTitle === 'function' && c.getTitle(), typeof c.getText === 'function' && c.getText()]) {
      if (typeof v === 'string' && v.trim()) { return v.trim(); }
    }
    return null;
  }, null);
  return {
    reference: reference || null,
    itemId: itemId && itemId !== id ? itemId : null, // auto itemIds equal the generated id
    xtype: c.xtype || null,
    label
  };
}

// Finds the declaration of a component with `keys` in a source text.
function findDeclaration(text, keys) {
  const tries = [];
  if (keys.reference) { tries.push(['reference', new RegExp(`\\breference\\s*:\\s*(['"])${escapeRe(keys.reference)}\\1`)]); }
  if (keys.itemId) { tries.push(['itemId', new RegExp(`\\bitemId\\s*:\\s*(['"])${escapeRe(keys.itemId)}\\1`)]); }
  for (const [via, re] of tries) {
    const m = re.exec(text);
    if (m) { return Object.assign(lineCol(text, m.index), { via, ambiguous: false }); }
  }
  if (!keys.xtype) { return null; }
  const xre = new RegExp(`\\bxtype\\s*:\\s*(['"])${escapeRe(keys.xtype)}\\1`, 'g');
  const hits = [];
  let m;
  while ((m = xre.exec(text))) { hits.push(m.index); }
  if (!hits.length) { return null; }
  if (keys.label) {
    const lre = new RegExp(`\\b(text|title|fieldLabel|label|html)\\s*:\\s*(['"])${escapeRe(keys.label)}\\2`);
    // The label must sit in the same object literal: look a short distance around each xtype.
    for (const at of hits) {
      const windowText = text.slice(Math.max(0, at - 300), at + 300);
      if (lre.test(windowText)) { return Object.assign(lineCol(text, at), { via: 'xtype+label', ambiguous: false }); }
    }
  }
  return Object.assign(lineCol(text, hits[0]), { via: 'xtype', ambiguous: hits.length > 1 });
}

// Stack lines -> app source frames ({ path, line, column, fn }), skipping
// framework, bundle and inspector frames. Paths are relative to the app root.
const SKIP = /node_modules\/|\/@sencha\/|ext-inspector|bootstrap\.js|microloader|(^|\/)main\.js$|webpack|ext-(modern|classic)?-?all/;

function parseStack(stack, origin) {
  const frames = [];
  String(stack || '').split('\n').forEach(line => {
    const l = line.trim();
    // Firefox/Safari: fn@url:line:col. Chrome: at fn (url:line:col) / at url:line:col.
    const m = (!/^at\s/.test(l) && /^([^@\s]*)@((?:https?|file):\/\/[^\s]+?):(\d+):(\d+)$/.exec(l)) ||
      /(?:at\s+(.*?)\s+\()?((?:https?|file):\/\/[^\s)]+?):(\d+):(\d+)\)?\s*$/.exec(l);
    if (!m) { return; }
    let url;
    try { url = new URL(m[2]); } catch (e) { return; }
    if (origin && url.origin !== origin) { return; }
    const path = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (!path || SKIP.test(path)) { return; }
    frames.push({ path, line: +m[3], column: +m[4], fn: (m[1] || '').replace(/^new\s+/, '') || null });
  });
  return frames;
}

function createOriginTracker({ Ext, win, source }) {
  const stacks = new WeakMap();
  let capturing = false;

  return {
    // Called synchronously when a component registers (see watch.js onRegister).
    capture(c) {
      if (!capturing || !c) { return; }
      const limit = Error.stackTraceLimit;
      try {
        Error.stackTraceLimit = 80;
        stacks.set(c, new Error().stack);
      } catch (e) { /* ignore */ } finally {
        Error.stackTraceLimit = limit;
      }
    },
    setCapturing(on) { capturing = !!on; return { capturing }; },
    state: () => ({ capturing }),

    async origin(c) {
      const keys = keysOf(c);
      let declared = null;
      const visited = new Set();
      // Nearest ancestors first; for each, its app classes (subclass first).
      for (let p = parentOf(c), depth = 0; p && depth < 25 && !declared; p = parentOf(p), depth++) {
        for (const className of appClassChain(p)) {
          if (visited.has(className)) { continue; }
          visited.add(className);
          const path = source.classPath(className);
          const text = path ? await source.fetchText(path) : null;
          const hit = text ? findDeclaration(text, keys) : null;
          if (hit) { declared = Object.assign({ path, className }, hit); break; }
        }
      }
      const stack = stacks.get(c);
      const origin = safe(() => win.location.origin, null);
      const frames = stack ? parseStack(stack, origin) : [];
      return {
        keys,
        declared,
        created: frames.length ? Object.assign({}, frames[0], { frames: frames.slice(0, 6) }) : null,
        capturing
      };
    },
    _stacks: stacks
  };
}

module.exports = { createOriginTracker, findDeclaration, parseStack, keysOf, appClassChain, isAppClass };
