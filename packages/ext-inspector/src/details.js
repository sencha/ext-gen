'use strict';

const { serialize } = require('./serialize');
const { summarize, safe, getPath } = require('./tree');

function classHierarchy(c) {
  const names = [];
  let cls = c.self;
  const seen = new Set();
  while (cls && !seen.has(cls)) {
    seen.add(cls);
    if (cls.$className) { names.push(cls.$className); }
    cls = cls.superclass && cls.superclass.self;
  }
  return names;
}

// Ext copies object/array defaults per instance, so identity alone would flag
// every `{}` default as changed. Fall back to a shallow structural comparison.
function sameAsDefault(value, def) {
  // undefined = never set on this instance, so it is effectively the default.
  if (value === undefined || value === def) { return true; }
  if (value === null) { return def == null; }
  if (typeof value !== 'object' || typeof def !== 'object' || def === null) { return false; }
  if (Array.isArray(value) !== Array.isArray(def)) { return false; }
  const shallow = { depth: 1, maxKeys: 50, maxItems: 50 };
  return JSON.stringify(serialize(value, shallow)) === JSON.stringify(serialize(def, shallow));
}

// Reads class-system configs WITHOUT calling getters: several Ext getters create
// things lazily (stores, view models, plugins), and inspecting must never change
// the app. Values come from the internal backing field (e.g. `_title`) or the
// plain property.
function readConfigs(c, serializeOpts) {
  const configurator = safe(() => c.self.getConfigurator(), null);
  if (!configurator || !configurator.configs) { return []; }
  const defaults = configurator.values || {};
  const out = [];
  const initial = c.initialConfig || {};
  const levels = classLevels(c);
  // configs/values are prototype-chained per class level, so Object.keys would
  // only see the configs declared by the leaf class. Walk the whole chain.
  const names = [];
  for (const name in configurator.configs) { names.push(name); }
  names.forEach(name => {
    const cfg = configurator.configs[name];
    const internal = cfg && cfg.names && cfg.names.internal;
    let value = safe(() => (internal && internal in c ? c[internal] : c[name]), undefined);
    if (value === undefined && name in initial) {
      value = initial[name];
    }
    // The nearest class level that owns a default for this config, e.g. an app
    // class (MyApp.view.Main) overriding a framework default.
    const owner = levels.find(l => Object.prototype.hasOwnProperty.call(l.values, name));
    const defaultFrom = owner ? owner.className : null;
    out.push({
      name,
      value: serialize(value, serializeOpts),
      setOnInstance: Object.prototype.hasOwnProperty.call(initial, name),
      defaultFrom,
      appClass: !!defaultFrom && !/^Ext\./.test(defaultFrom),
      isDefault: sameAsDefault(value, defaults[name])
    });
  });
  // What the developer wrote comes first: instance config, then app-class
  // defaults, then values changed at runtime, then untouched framework defaults.
  const rank = e => (e.setOnInstance ? 0 : e.appClass ? 1 : !e.isDefault ? 2 : 3);
  out.sort((a, b) => (rank(a) - rank(b)) || a.name.localeCompare(b.name));
  return out;
}

// Classic (and plenty of app code) sets things like columns/store/title as plain
// class-body properties rather than `config` entries, so the config system can't
// see them. List data members declared on the app's own classes (not Ext.*),
// nearest class wins, excluding anything already reported as a config.
const CLASS_PLUMBING = new Set(['xtype', 'alias', 'alternateClassName', 'requires', 'uses', 'mixins',
  'config', 'cachedConfig', 'eventedConfig', 'platformConfig', 'statics', 'inheritableStatics', 'self', 'superclass',
  // added to class prototypes by the class system / modern toolkit itself
  'defaultConfig', 'xtypes', 'xtypesChain', 'xtypesMap', 'identifiablePrefix', 'uiReferences',
  'classClsList', 'renderTemplate', '_elementConfig', '_elementListeners']);

function appMembers(c, configNames, serializeOpts) {
  const out = [];
  const seen = new Set(configNames);
  let cls = c.self;
  const visited = new Set();
  while (cls && !visited.has(cls)) {
    visited.add(cls);
    const className = cls.$className || '';
    if (className && !/^Ext\./.test(className) && cls.prototype) {
      Object.keys(cls.prototype).forEach(name => {
        if (seen.has(name) || name[0] === '$' || CLASS_PLUMBING.has(name)) { return; }
        // Modern caches each config's default on the prototype as `_<config>`.
        if (name[0] === '_' && configNames.includes(name.slice(1))) { return; }
        const protoVal = safe(() => cls.prototype[name], undefined);
        if (typeof protoVal === 'function') { return; }
        seen.add(name);
        const current = safe(() => c[name], protoVal);
        const entry = { name, declaredBy: className, value: serialize(current, serializeOpts) };
        // Classic consumes some members at init (e.g. listeners, cls -> null); keep what was written.
        if (current !== protoVal) { entry.declared = serialize(protoVal, serializeOpts); }
        out.push(entry);
      });
    }
    cls = cls.superclass && cls.superclass.self;
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function classLevels(c) {
  const levels = [];
  let cls = c.self;
  const seen = new Set();
  while (cls && !seen.has(cls)) {
    seen.add(cls);
    const conf = safe(() => cls.getConfigurator(), null);
    if (conf && conf.values) { levels.push({ className: cls.$className || null, values: conf.values }); }
    cls = cls.superclass && cls.superclass.self;
  }
  return levels;
}

function rectOf(c) {
  return safe(() => {
    const el = c.el || c.element;
    const dom = el && (el.dom || el);
    if (!dom || typeof dom.getBoundingClientRect !== 'function') { return null; }
    const r = dom.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height, visible: r.width > 0 && r.height > 0 };
  }, null);
}

function getDetails(Ext, c, options) {
  const serializeOpts = Object.assign({ depth: 2, refFor: options && options.refFor }, options && options.serialize);
  const summary = summarize(c, 0);
  delete summary.childCount;
  const configs = readConfigs(c, serializeOpts);
  return {
    summary,
    classes: classHierarchy(c),
    xtypes: safe(() => (typeof c.getXTypes === 'function' ? c.getXTypes().split('/') : []), []),
    mixins: safe(() => Object.keys(c.mixins || {}), []),
    path: getPath(Ext, summary.id),
    rendered: safe(() => c.rendered !== false, true),
    rect: rectOf(c),
    // Raw fields only: getViewModel()/getController() can instantiate lazily.
    viewModel: serialize(safe(() => c._viewModel || (c.viewModel && c.viewModel.isViewModel ? c.viewModel : null), null), serializeOpts),
    controller: serialize(safe(() => c._controller || (c.controller && c.controller.isViewController ? c.controller : null), null), serializeOpts),
    initialConfig: serialize(c.initialConfig || {}, serializeOpts),
    configs,
    appMembers: appMembers(c, configs.map(e => e.name), serializeOpts)
  };
}

module.exports = { getDetails, readConfigs, classHierarchy, rectOf };
