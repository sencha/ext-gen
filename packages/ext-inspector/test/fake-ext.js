'use strict';

// Minimal stand-in for the parts of Ext JS the agent touches. Each component
// can be shaped "classic" (ownerCt / floatParent) or "modern" (getParent).

// Like real Ext.Configurator, configs/values are prototype-chained onto the
// superclass's, so a subclass has no *own* entries for inherited configs.
function makeClass(className, configs, values, superclass) {
  const parent = superclass ? superclass.getConfigurator() : { configs: {}, values: {} };
  const configurator = { configs: Object.create(parent.configs), values: Object.assign(Object.create(parent.values), values) };
  Object.keys(configs || {}).forEach(name => {
    configurator.configs[name] = { names: { internal: '_' + name } };
  });
  const cls = { $className: className, $isClass: true, getConfigurator: () => configurator };
  cls.superclass = superclass ? { self: superclass } : null;
  return cls;
}

function createFakeExt(options) {
  const opts = Object.assign({ toolkit: 'modern', version: '8.1.0' }, options);
  const registry = new Map();
  let auto = 0;

  const ComponentManager = {
    getAll: () => Array.from(registry.values()),
    register(c) { registry.set(c.getId(), c); },
    unregister(c) { registry.delete(c.getId()); }
  };

  const BaseClass = makeClass('Ext.Component', { title: 1, hidden: 1 }, { title: null, hidden: false });

  function create(cfg) {
    cfg = cfg || {};
    const id = cfg.id || ('cmp-' + (++auto));
    const items = [];
    const c = {
      isComponent: true,
      $className: cfg.className || 'Ext.Component',
      xtype: cfg.xtype || 'component',
      self: cfg.self || BaseClass,
      initialConfig: Object.assign({}, cfg.initialConfig),
      reference: cfg.reference || null,
      itemId: cfg.itemId || id,
      destroyed: false,
      getId: () => id,
      getRefItems: () => items.slice(),
      fireEventArgs() { return true; },
      add(child) {
        items.push(child);
        if (opts.toolkit === 'classic') { child.ownerCt = c; } else { child._parent = c; }
        return child;
      }
    };
    if (opts.toolkit === 'modern') { c.getParent = function () { return this._parent || null; }; }
    if (cfg.title !== undefined) { c._title = cfg.title; }
    if (cfg.text !== undefined) { c.text = cfg.text; }
    if (cfg.floatParent) { c.floatParent = cfg.floatParent; }
    ComponentManager.register(c);
    return c;
  }

  const Ext = {
    manifest: { toolkit: opts.toolkit, profile: 'desktop', name: 'FakeApp' },
    getVersion: () => ({ version: opts.version }),
    ComponentManager,
    getCmp: id => registry.get(id) || null,
    onReady: fn => fn(),
    ComponentQuery: {
      // Supports just "xtype" and "#id" — enough for protocol tests.
      query(sel) {
        if (sel === '[[bad') { throw new Error('Invalid ComponentQuery selector: "[[bad"'); }
        const all = ComponentManager.getAll();
        if (sel[0] === '#') { return all.filter(c => c.getId() === sel.slice(1)); }
        return all.filter(c => c.xtype === sel);
      }
    }
  };

  return { Ext, create, destroy(c) { c.destroyed = true; ComponentManager.unregister(c); }, BaseClass, makeClass };
}

module.exports = { createFakeExt, makeClass };
