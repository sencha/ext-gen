'use strict';

// Component tree built from the flat Ext.ComponentManager registry plus parent
// links. This works the same way for classic (ownerCt / floatParent) and modern
// (getParent) without toolkit-specific walkers.

function safe(fn, fallback) {
  try { const v = fn(); return v === undefined ? fallback : v; } catch (e) { return fallback; }
}

function idOf(c) {
  return safe(() => (typeof c.getId === 'function' ? c.getId() : c.id), null);
}

function isAlive(c) {
  return !!c && !c.destroyed && !c.isDestroyed;
}

function parentOf(c) {
  return safe(() => {
    if (typeof c.getRefOwner === 'function') {
      const o = c.getRefOwner();
      if (o) { return o; }
    }
    return c.ownerCt || c.floatParent || c.ownerCmp ||
      (typeof c.getParent === 'function' ? c.getParent() : null) ||
      // Internal widgets: plugins keep `cmp`, scroll indicators hang off their scroller.
      (c.cmp && c.cmp.isComponent ? c.cmp : null) ||
      (c._scroller && c._scroller.component) || null;
  }, null);
}

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };

// Titles/text are often HTML (e.g. '&#160;' placeholders); show them as plain text.
function plainText(v) {
  return v
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
      if (ENTITIES[e.toLowerCase()] != null) { return ENTITIES[e.toLowerCase()]; }
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function firstString(candidates) {
  for (const get of candidates) {
    const v = safe(get, null);
    if (typeof v !== 'string') { continue; }
    const s = plainText(v);
    if (s) { return s.length > 60 ? s.slice(0, 57) + '...' : s; }
  }
  return null;
}

function labelOf(c) {
  return firstString([
    () => c.title,
    () => (typeof c.getTitle === 'function' ? c.getTitle() : null),
    () => c.text,
    () => (typeof c.getText === 'function' ? c.getText() : null),
    () => c.fieldLabel,
    () => (typeof c.getLabel === 'function' ? c.getLabel() : null),
    () => c.name
  ]);
}

function summarize(c, childCount) {
  const xtype = safe(() => c.xtype || (typeof c.getXType === 'function' ? c.getXType() : null), null) || null;
  return {
    id: idOf(c),
    xtype,
    // No xtype = framework-internal widget (scroll bars, plugins...); UIs may hide these.
    internal: !xtype,
    className: c.$className || null,
    label: labelOf(c),
    itemId: safe(() => (typeof c.getItemId === 'function' ? c.getItemId() : c.itemId), null),
    reference: safe(() => (typeof c.getReference === 'function' ? c.getReference() : c.reference), null),
    hidden: !!safe(() => (typeof c.isHidden === 'function' ? c.isHidden() : c.hidden), false),
    disabled: !!safe(() => (typeof c.isDisabled === 'function' ? c.isDisabled() : c.disabled), false),
    floating: safe(() => !!(c.floating || c.floated || (typeof c.getFloated === 'function' && c.getFloated())), false),
    childCount: childCount || 0
  };
}

// Returns { nodes: Map<id, {cmp, order, parentId, children: id[]}>, roots: id[] }
function buildIndex(Ext) {
  const all = Ext.ComponentManager.getAll().filter(isAlive);
  const nodes = new Map();
  all.forEach((cmp, order) => {
    const id = idOf(cmp);
    if (id != null && !nodes.has(id)) {
      nodes.set(id, { cmp, order, parentId: null, children: [] });
    }
  });

  for (const [id, node] of nodes) {
    const p = parentOf(node.cmp);
    const pid = p ? idOf(p) : null;
    if (pid != null && pid !== id && nodes.has(pid)) {
      node.parentId = pid;
      nodes.get(pid).children.push(id);
    }
  }

  // Break any parent cycles (defensive: should not happen in a healthy app).
  for (const [id, node] of nodes) {
    const seen = new Set([id]);
    let pid = node.parentId;
    while (pid != null) {
      if (seen.has(pid)) {
        const parent = nodes.get(node.parentId);
        parent.children = parent.children.filter(c => c !== id);
        node.parentId = null;
        break;
      }
      seen.add(pid);
      pid = nodes.get(pid).parentId;
    }
  }

  // Order children as the container orders them; unknown ones keep registry order.
  for (const [, node] of nodes) {
    if (node.children.length < 2) { continue; }
    const refItems = safe(() => (typeof node.cmp.getRefItems === 'function' ? node.cmp.getRefItems(false) : []), []) || [];
    const pos = new Map();
    refItems.forEach((c, i) => pos.set(idOf(c), i));
    const rank = id => (pos.has(id) ? pos.get(id) : 1e9 + nodes.get(id).order);
    node.children.sort((a, b) => rank(a) - rank(b));
  }

  const roots = [];
  for (const [id, node] of nodes) {
    if (node.parentId == null) { roots.push(id); }
  }
  return { nodes, roots };
}

// Nested summaries. depth limits how far children are expanded; nodes beyond
// the limit still report childCount so the UI can lazy-load them.
function getTree(Ext, options) {
  const opts = Object.assign({ rootId: null, depth: Infinity }, options);
  const { nodes, roots } = buildIndex(Ext);

  function toNode(id, depth) {
    const n = nodes.get(id);
    const out = summarize(n.cmp, n.children.length);
    if (depth < opts.depth) {
      out.children = n.children.map(cid => toNode(cid, depth + 1));
    }
    return out;
  }

  if (opts.rootId != null) {
    if (!nodes.has(opts.rootId)) { return { roots: [], total: nodes.size }; }
    return { roots: [toNode(opts.rootId, 0)], total: nodes.size };
  }
  return { roots: roots.map(id => toNode(id, 0)), total: nodes.size };
}

// Ancestor ids from the root down to (and excluding) the given component.
function getPath(Ext, id) {
  const { nodes } = buildIndex(Ext);
  if (!nodes.has(id)) { return null; }
  const path = [];
  let pid = nodes.get(id).parentId;
  while (pid != null) {
    path.unshift(pid);
    pid = nodes.get(pid).parentId;
  }
  return path;
}

module.exports = { buildIndex, getTree, getPath, summarize, parentOf, idOf, isAlive, safe };
