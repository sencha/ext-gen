'use strict';

const { serialize } = require('./serialize');
const { parentOf, isAlive, safe, idOf } = require('./tree');

// View models, stores and records. Objects without stable ids are addressed by
// handles from refs.js.

function ownViewModel(c) {
  return safe(() => {
    const vm = c._viewModel || c.viewModel;
    return vm && vm.isViewModel ? vm : null;
  }, null);
}

// The view model a component binds against: its own, or the nearest ancestor's.
function viewModelFor(c) {
  const seen = new Set();
  for (let cur = c; cur && !seen.has(cur); cur = parentOf(cur)) {
    seen.add(cur);
    const vm = ownViewModel(cur);
    if (vm) { return { vm, owner: cur }; }
  }
  return null;
}

function ownerOfViewModel(vm) {
  return safe(() => (typeof vm.getView === 'function' ? vm.getView() : vm.view), null);
}

function describeViewModel(vm, opts) {
  const s = Object.assign({ depth: 3 }, opts.serialize);
  const data = safe(() => (typeof vm.getData === 'function' ? vm.getData() : vm.data), {}) || {};
  // Child view model data objects chain to their parent's; show only own keys here.
  const own = {};
  Object.keys(data).forEach(k => { own[k] = data[k]; });

  const formulasCfg = safe(() => (typeof vm.getFormulas === 'function' ? vm.getFormulas() : vm.formulas), null) || {};
  const formulas = Object.keys(formulasCfg).map(name => ({
    name,
    value: serialize(safe(() => vm.get(name), undefined), Object.assign({ refFor: opts.refFor }, s))
  }));

  const storeInfo = safe(() => vm.storeInfo, null) || {};
  const stores = Object.keys(storeInfo).map(name => ({ name, store: serialize(storeInfo[name], { refFor: opts.refFor }) }));

  const owner = ownerOfViewModel(vm);
  return {
    ref: opts.refFor(vm),
    className: vm.$className || null,
    owner: owner && isAlive(owner) ? { id: idOf(owner), xtype: owner.xtype || null } : null,
    data: serialize(own, Object.assign({ refFor: opts.refFor }, s)),
    formulas,
    stores
  };
}

function bindDescriptors(c) {
  const fromClass = safe(() => c.self.getConfigurator().values.bind, null);
  const fromInstance = safe(() => c.initialConfig.bind, null);
  const norm = b => (typeof b === 'string' ? { value: b } : (b && typeof b === 'object' ? b : {}));
  return Object.assign({}, norm(fromClass), norm(fromInstance));
}

// { chain: [own/nearest vm, parent, ...], bindings: [{ config, descriptor, value }] } or null
function getViewModelInfo(c, opts) {
  const found = viewModelFor(c);
  const descriptors = bindDescriptors(c);
  const live = safe(() => (typeof c.getBind === 'function' ? c.getBind() : null), null) || {};
  const bindings = Object.keys(descriptors).map(config => {
    const b = live[config];
    const value = safe(() => (b && typeof b.getValue === 'function' ? b.getValue() : undefined), undefined);
    return {
      config,
      descriptor: typeof descriptors[config] === 'string' ? descriptors[config] : serialize(descriptors[config], { depth: 1 }),
      value: serialize(value, { depth: 2, refFor: opts.refFor })
    };
  });
  if (!found && !bindings.length) { return null; }
  const chain = [];
  const seen = new Set();
  for (let vm = found && found.vm; vm && !seen.has(vm); vm = safe(() => vm.getParent(), null)) {
    seen.add(vm);
    chain.push(describeViewModel(vm, opts));
  }
  return { inherited: !!found && found.owner !== c, chain, bindings };
}

// ---------------------------------------------------------------- stores

function modelName(store) {
  return safe(() => {
    const m = store.getModel();
    return m && (m.$className || m.entityName) || null;
  }, null);
}

function storeSummary(store, refFor, usedBy) {
  return {
    ref: refFor(store),
    storeId: safe(() => (typeof store.getStoreId === 'function' ? store.getStoreId() : store.storeId), null),
    className: store.$className || null,
    model: modelName(store),
    count: safe(() => store.getCount(), null),
    total: safe(() => (typeof store.getTotalCount === 'function' ? store.getTotalCount() : null), null),
    loading: !!safe(() => store.isLoading(), false),
    remoteSort: !!safe(() => store.getRemoteSort(), false),
    remoteFilter: !!safe(() => store.getRemoteFilter(), false),
    filters: safe(() => store.getFilters().getCount(), 0),
    sorters: safe(() => store.getSorters().getCount(), 0),
    internal: /^ext-empty-store$/.test(String(safe(() => store.getStoreId(), store.storeId) || '')),
    source: safe(() => {
      const src = typeof store.getSource === 'function' ? store.getSource() : null;
      return src && src !== store && src.isStore ? refFor(src) : null;
    }, null),
    usedBy: usedBy || []
  };
}

// Every store reachable from the StoreManager, live components and view models.
function collectStores(Ext) {
  const found = new Map(); // store -> Set(component ids)
  const add = (s, cid) => {
    if (!s || !s.isStore || s.destroyed || s.isDestroyed) { return; }
    if (!found.has(s)) { found.set(s, new Set()); }
    if (cid != null) { found.get(s).add(cid); }
    // Wrapper stores (e.g. a grouped grid's GroupStore, chained stores) sit on a
    // source store that holds the real data; list it too.
    const source = safe(() => (typeof s.getSource === 'function' ? s.getSource() : null), null);
    if (source && source !== s && source.isStore) { add(source, cid); }
  };
  safe(() => Ext.data.StoreManager.each(s => { add(s); }), null);
  safe(() => Ext.ComponentManager.getAll(), []).forEach(c => {
    if (!isAlive(c)) { return; }
    add(safe(() => c._store || c.store, null), idOf(c));
    const vm = ownViewModel(c);
    if (vm) { Object.values(safe(() => vm.storeInfo, null) || {}).forEach(s => add(s)); }
  });
  return found;
}

function listStores(Ext, refFor) {
  const out = [];
  for (const [store, users] of collectStores(Ext)) {
    out.push(storeSummary(store, refFor, Array.from(users)));
  }
  return out.sort((a, b) => (a.internal - b.internal) || String(a.storeId || a.className).localeCompare(String(b.storeId || b.className)));
}

function recordSummary(rec, refFor) {
  const modified = safe(() => Object.keys(rec.modified || {}), []);
  return {
    ref: refFor(rec),
    id: safe(() => rec.getId(), null),
    phantom: !!rec.phantom,
    dirty: !!safe(() => rec.dirty, false),
    modified,
    data: serialize(safe(() => rec.getData(), {}), { depth: 2, maxKeys: 60, refFor })
  };
}

function getStoreRecords(store, refFor, start, limit) {
  const fields = safe(() => store.getModel().getFields().map(f => ({
    name: f.name || (f.getName && f.getName()),
    type: (f.type && (f.type.type || f.type)) || (f.getType && f.getType()) || null
  })), []);
  const all = safe(() => store.getRange(), []) || [];
  const from = Math.max(0, start || 0);
  const to = Math.min(all.length, from + Math.max(1, Math.min(500, limit || 50)));
  return {
    summary: storeSummary(store, refFor),
    fields,
    start: from,
    records: all.slice(from, to).map(r => recordSummary(r, refFor))
  };
}

module.exports = { getViewModelInfo, viewModelFor, listStores, getStoreRecords, recordSummary, storeSummary };
