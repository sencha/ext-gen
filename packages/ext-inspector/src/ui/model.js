'use strict';

// Pure view-model helpers for the overlay (no DOM, unit-tested in Node).

// id -> { node, parentId, depth }
function indexTree(roots) {
  const index = new Map();
  (function walk(nodes, parentId, depth) {
    nodes.forEach(n => {
      index.set(n.id, { node: n, parentId, depth });
      if (n.children) { walk(n.children, n.id, depth + 1); }
    });
  })(roots || [], null, 0);
  return index;
}

// Ids to expand by default: everything shallower than `depth`, except hidden
// nodes (e.g. the global message box / tooltip singletons).
function defaultExpanded(roots, depth) {
  const out = new Set();
  (function walk(nodes, d) {
    nodes.forEach(n => {
      if (d < depth && !n.hidden && n.children && n.children.length) {
        out.add(n.id);
        walk(n.children, d + 1);
      }
    });
  })(roots || [], 0);
  return out;
}

function textMatcher(text) {
  const q = String(text || '').trim().toLowerCase();
  if (!q) { return null; }
  return n => [n.xtype, n.label, n.id, n.reference, n.itemId, n.className]
    .some(v => v != null && String(v).toLowerCase().includes(q));
}

// Flattens the tree into visible rows.
//  - expanded: Set of open ids (ignored while a filter is active)
//  - match: predicate or null. With a filter, matches and their ancestors are
//    shown, everything else is hidden.
//  - showInternal: include framework-internal widgets
function flattenTree(roots, options) {
  const opts = Object.assign({ expanded: new Set(), match: null, showInternal: false }, options);
  const rows = [];

  // With a filter: which nodes are matches or have a matching descendant?
  const keep = new Map();
  const matched = new Set();
  function scan(n) {
    if (!opts.showInternal && n.internal) { keep.set(n.id, false); return false; }
    let any = !!(opts.match && opts.match(n));
    if (any) { matched.add(n.id); }
    (n.children || []).forEach(c => { if (scan(c)) { any = true; } });
    keep.set(n.id, any);
    return any;
  }
  if (opts.match) { (roots || []).forEach(scan); }

  (function walk(nodes, depth) {
    nodes.forEach(n => {
      if (!opts.showInternal && n.internal) { return; }
      if (opts.match && !keep.get(n.id)) { return; }
      const visibleChildren = (n.children || []).filter(c => opts.showInternal || !c.internal);
      const hasChildren = opts.match
        ? visibleChildren.some(c => keep.get(c.id))
        : visibleChildren.length > 0 || (!n.children && n.childCount > 0);
      const isOpen = opts.match ? true : opts.expanded.has(n.id);
      rows.push({ node: n, depth, hasChildren, isOpen, isMatch: matched.has(n.id) });
      if (hasChildren && isOpen && n.children) { walk(n.children, depth + 1); }
    });
  })(orderRoots(roots || []), 0);

  return rows;
}

// Visible roots (the app) before hidden ones (framework singletons); stable otherwise.
function orderRoots(roots) {
  return roots.map((n, i) => [n, i]).sort((a, b) => (!!a[0].hidden - !!b[0].hidden) || a[1] - b[1]).map(p => p[0]);
}

// Ancestors to open so `id` becomes visible.
function ancestorsOf(index, id) {
  const out = [];
  let e = index.get(id);
  while (e && e.parentId != null) {
    out.push(e.parentId);
    e = index.get(e.parentId);
  }
  return out;
}

// One-line preview of a serialized value (see src/serialize.js tags).
function preview(v, budget) {
  budget = budget == null ? 60 : budget;
  let s;
  if (v === null) { s = 'null'; } else if (typeof v === 'string') { s = JSON.stringify(v); } else if (typeof v !== 'object') { s = String(v); } else if (Array.isArray(v)) {
    s = `Array(${v.filter(x => !(x && x.$t === 'truncated')).length + v.reduce((n, x) => n + (x && x.$t === 'truncated' ? x.remaining : 0), 0)})`;
  } else if (v.$t) {
    switch (v.$t) {
      case 'undefined': s = 'undefined'; break;
      case 'number': case 'bigint': s = v.v; break;
      case 'symbol': s = v.v; break;
      case 'string': s = JSON.stringify(v.v) + '…'; break;
      case 'function': s = `ƒ ${v.name || 'anonymous'}()`; break;
      case 'class': s = `class ${v.className}`; break;
      case 'date': s = v.v; break;
      case 'regexp': s = v.v; break;
      case 'component': s = `${v.xtype || v.className} #${v.id}`; break;
      case 'store': s = `Store${v.storeId ? ' "' + v.storeId + '"' : ''} (${v.count == null ? '?' : v.count})`; break;
      case 'record': s = `${v.className || 'Record'} #${v.id}`; break;
      case 'instance': s = v.className || 'Object'; break;
      case 'element': s = `Element <${v.tag}${v.id ? '#' + v.id : ''}>`; break;
      case 'dom': s = `<${v.tag}${v.id ? '#' + v.id : ''}>`; break;
      case 'circular': s = '[circular]'; break;
      case 'more': s = v.kind === 'array' ? `Array(${v.size == null ? '…' : v.size})` : `${v.className || ''}{…${v.size == null ? '' : ' ' + v.size + ' keys'}}`; break;
      case 'error': s = `⚠ ${v.message}`; break;
      default: s = v.$t;
    }
  } else {
    const keys = Object.keys(v).filter(k => k !== '$className' && k !== '$truncated');
    const parts = [];
    let used = 0;
    for (const k of keys) {
      const child = v[k];
      const p = `${k}: ${child && typeof child === 'object' && !child.$t ? (Array.isArray(child) ? '[…]' : '{…}') : preview(child, 20)}`;
      if (used + p.length > budget) { parts.push('…'); break; }
      parts.push(p);
      used += p.length + 2;
    }
    s = `${v.$className ? v.$className + ' ' : ''}{${parts.join(', ')}}`;
  }
  return s.length > budget ? s.slice(0, budget - 1) + '…' : s;
}

// Whether a serialized value can be expanded in the value viewer.
function isExpandable(v) {
  if (!v || typeof v !== 'object') { return false; }
  if (Array.isArray(v)) { return v.length > 0; }
  if (v.$t) { return false; }
  return Object.keys(v).some(k => k !== '$className' && k !== '$truncated');
}

// Groups for the configs list (order = display order).
const CONFIG_GROUPS = [
  { key: 'instance', title: 'Set on instance', test: c => c.setOnInstance },
  { key: 'app', title: 'From app classes', test: c => !c.setOnInstance && c.appClass },
  { key: 'runtime', title: 'Changed at runtime', test: c => !c.setOnInstance && !c.appClass && !c.isDefault },
  { key: 'default', title: 'Framework defaults', test: c => !c.setOnInstance && !c.appClass && c.isDefault }
];

function groupConfigs(configs) {
  return CONFIG_GROUPS.map(g => ({ key: g.key, title: g.title, items: (configs || []).filter(g.test) }))
    .filter(g => g.items.length);
}


// Turns the theme choice into a class list + inline CSS variables for the root.
//  system: follow the OS; light/dark: fixed; app: the app's own Ext theme
//  colors (falls back to system when they can't be detected).
function resolveTheme(choice, systemDark, app) {
  if (choice === 'light') { return { cls: '', style: null, title: 'Theme: light' }; }
  if (choice === 'dark') { return { cls: ' dark', style: null, title: 'Theme: dark' }; }
  if (choice === 'app') {
    if (!app || !app.background || !app.foreground) {
      return { cls: systemDark ? ' dark' : '', style: null, title: 'App theme could not be detected; following the system' };
    }
    const style = { '--app-bg': app.background, '--app-fg': app.foreground, '--app-accent': app.accent || (app.dark ? '#4493f8' : '#0969da') };
    if (app.divider) { style['--app-line'] = app.divider; }
    return { cls: ' app' + (app.dark ? ' dark' : ''), style, title: `Theme: app (${app.themeName || 'Ext theme'}, ${app.dark ? 'dark' : 'light'})` };
  }
  return { cls: systemDark ? ' dark' : '', style: null, title: `Theme: system (${systemDark ? 'dark' : 'light'})` };
}

module.exports = { resolveTheme, indexTree, defaultExpanded, textMatcher, flattenTree, ancestorsOf, preview, isExpandable, groupConfigs };
