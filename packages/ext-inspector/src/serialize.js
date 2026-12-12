'use strict';

// Converts arbitrary values (Ext instances, DOM nodes, cycles, functions...)
// into plain JSON-safe data. Everything crossing the agent boundary goes
// through here, so the UI (in-page now, DevTools extension later) never holds
// live references into the application.
//
// Non-JSON values are tagged objects: { $t: '<kind>', ... }. With options.refFor,
// stores/records/view models also carry a `ref` handle the UI can request by.

const DEFAULTS = { depth: 2, maxKeys: 100, maxItems: 100, maxString: 1000 };

function idOf(v) {
  try { return typeof v.getId === 'function' ? v.getId() : (v.id !== undefined ? v.id : null); } catch (e) { return null; }
}

function describeRef(v, opts) {
  const refFor = opts && opts.refFor;
  const ref = obj => (refFor ? refFor(obj) : undefined);
  const out = tagged => {
    if (tagged.ref === undefined) { delete tagged.ref; }
    return tagged;
  };
  // Recognised Ext / DOM objects are always shown as references, never expanded,
  // so the protocol stays small and side-effect free.
  if (v.isComponent || v.isWidget) {
    return { $t: 'component', id: idOf(v), xtype: v.xtype || null, className: v.$className || null };
  }
  if (v.isStore) {
    let count = null;
    try { count = typeof v.getCount === 'function' ? v.getCount() : null; } catch (e) { /* ignore */ }
    return out({ $t: 'store', storeId: v.storeId || (v.getStoreId && v.getStoreId()) || null, className: v.$className || null, count, ref: ref(v) });
  }
  if (v.isModel) {
    return out({ $t: 'record', id: idOf(v), className: v.$className || null, ref: ref(v) });
  }
  if (v.isViewModel || v.isViewController || v.isController) {
    return out({ $t: 'instance', className: v.$className || null, id: idOf(v), ref: ref(v) });
  }
  if (v.$isClass) {
    return { $t: 'class', className: v.$className || null };
  }
  if (typeof v.nodeType === 'number' && typeof v.nodeName === 'string') {
    return { $t: 'dom', tag: v.nodeName.toLowerCase(), id: v.id || null, cls: typeof v.className === 'string' ? v.className : null };
  }
  if (v.dom && typeof v.dom.nodeType === 'number') {
    return { $t: 'element', id: v.id || null, tag: v.dom.nodeName ? v.dom.nodeName.toLowerCase() : null };
  }
  if (typeof Window !== 'undefined' && v instanceof Window) {
    return { $t: 'window' };
  }
  return null;
}

function serialize(value, options) {
  const opts = Object.assign({}, DEFAULTS, options);
  const seen = new WeakSet();

  function walk(v, depth) {
    if (v === null) { return null; }
    switch (typeof v) {
      case 'string':
        return v.length > opts.maxString ? { $t: 'string', v: v.slice(0, opts.maxString), length: v.length } : v;
      case 'boolean':
        return v;
      case 'number':
        return Number.isFinite(v) && !Object.is(v, -0) ? v : { $t: 'number', v: String(Object.is(v, -0) ? '-0' : v) };
      case 'undefined':
        return { $t: 'undefined' };
      case 'bigint':
        return { $t: 'bigint', v: v.toString() };
      case 'symbol':
        return { $t: 'symbol', v: v.toString() };
      case 'function':
        if (v.$isClass) { return { $t: 'class', className: v.$className || null }; }
        return { $t: 'function', name: v.name || v.$name || null };
    }

    // objects
    if (v instanceof Date) { return { $t: 'date', v: isNaN(v) ? 'Invalid Date' : v.toISOString() }; }
    if (v instanceof RegExp) { return { $t: 'regexp', v: String(v) }; }

    const tagged = describeRef(v, opts);
    if (tagged) { return tagged; }

    if (seen.has(v)) { return { $t: 'circular' }; }

    const isArray = Array.isArray(v);
    if (depth >= opts.depth) {
      let size = null;
      try { size = isArray ? v.length : Object.keys(v).length; } catch (e) { /* ignore */ }
      return { $t: 'more', kind: isArray ? 'array' : 'object', className: v.$className || null, size };
    }

    seen.add(v);
    try {
      if (isArray) {
        const out = v.slice(0, opts.maxItems).map(item => walk(item, depth + 1));
        if (v.length > opts.maxItems) { out.push({ $t: 'truncated', remaining: v.length - opts.maxItems }); }
        return out;
      }
      const out = {};
      if (v.$className) { out.$className = v.$className; }
      let keys;
      try { keys = Object.keys(v); } catch (e) { return { $t: 'error', message: String(e && e.message || e) }; }
      keys.slice(0, opts.maxKeys).forEach(k => {
        let child;
        try { child = v[k]; } catch (e) { out[k] = { $t: 'error', message: String(e && e.message || e) }; return; }
        out[k] = walk(child, depth + 1);
      });
      if (keys.length > opts.maxKeys) { out.$truncated = keys.length - opts.maxKeys; }
      return out;
    } finally {
      seen.delete(v);
    }
  }

  return walk(value, 0);
}

module.exports = { serialize };
