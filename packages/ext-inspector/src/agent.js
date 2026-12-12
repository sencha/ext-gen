'use strict';

const { detect } = require('./env');
const { getTree, isAlive, safe } = require('./tree');
const { getDetails, rectOf } = require('./details');
const { watchRegistry } = require('./watch');
const { componentAt } = require('./locate');
const { createRefs } = require('./refs');
const { createPageTools } = require('./pagetools');
const { createSourceLocator } = require('./source');
const { getViewModelInfo, listStores, getStoreRecords, recordSummary } = require('./data');
const { createEventRecorder } = require('./events');
const { readAppTheme } = require('./theme');
const { createLayoutHook } = require('./layouthook');
const { createNetworkRecorder } = require('./network');
const { createPerfRecorder } = require('./perf');
const { getAppInfo, goToRoute } = require('./appinfo');
const { createOriginTracker } = require('./origin');
const { PROTOCOL_VERSION } = require('./protocol');

const AGENT_VERSION = require('../package.json').version;

// The agent is the only code that touches Ext. It answers protocol requests
// (sync or async) and emits events. Frontends address components by id and
// other objects (stores, records, view models) by handle; they never hold live
// references.
function createAgent({ Ext, window: win, watchOptions }) {
  const subscribers = new Set();
  const env = detect(Ext);
  const refs = createRefs();
  const refFor = refs.refFor;

  function emit(event, payload) {
    subscribers.forEach(fn => {
      try { fn({ type: 'event', event, payload }); } catch (e) { /* isolate frontends */ }
    });
  }

  function cmpById(id) {
    const c = id != null ? Ext.getCmp(id) : null;
    if (!isAlive(c)) { throw new Error(`No live component with id "${id}"`); }
    return c;
  }

  function byRef(ref, check, what) {
    const o = refs.get(ref);
    if (!o || !check(o)) { throw new Error(`No live ${what} for handle "${ref}"`); }
    return o;
  }

  const page = createPageTools({ Ext, win, getCmp: id => safe(() => (isAlive(Ext.getCmp(id)) ? Ext.getCmp(id) : null), null), emit });
  const source = createSourceLocator({ Ext, win });
  const layoutHook = createLayoutHook(Ext);
  const recorder = createEventRecorder({ Ext, emit, refFor, layoutHook });
  const network = createNetworkRecorder({ Ext, emit, refFor });
  const perf = createPerfRecorder({ Ext, layoutHook });
  const origins = createOriginTracker({ Ext, win, source });

  // Live editing only goes through real setters, so Ext's own apply/update logic runs.
  function setConfig(c, name, value) {
    const cfg = safe(() => c.self.getConfigurator().configs[name], null);
    const setter = (cfg && cfg.names && cfg.names.set) || ('set' + name.charAt(0).toUpperCase() + name.slice(1));
    if (typeof c[setter] !== 'function') { throw new Error(`${c.$className} has no ${setter}() for "${name}"`); }
    c[setter](value);
  }

  const commands = {
    hello: () => ({ protocol: PROTOCOL_VERSION, agentVersion: AGENT_VERSION, ext: env, pageTools: page.available }),

    // ---- components
    'tree.get': p => getTree(Ext, { rootId: p.rootId, depth: p.depth == null ? Infinity : p.depth }),
    'component.get': p => getDetails(Ext, cmpById(p.id), Object.assign({ refFor }, p)),
    'component.rect': p => rectOf(cmpById(p.id)),
    'component.at': p => componentAt(Ext, win && win.document, Number(p.x), Number(p.y), p.ignore),
    // Exposes the component to the browser console as $ext (like Vue's $vm).
    'component.inspect': p => {
      const c = cmpById(p.id);
      if (win) { win.$ext = c; }
      return { id: p.id, global: '$ext' };
    },
    'component.set': p => {
      setConfig(cmpById(p.id), String(p.name), p.value);
      return { ok: true };
    },
    query: p => {
      const selector = String(p.selector || '').trim();
      if (!selector) { return { ids: [] }; }
      try {
        return { ids: Ext.ComponentQuery.query(selector).filter(isAlive).map(c => c.getId()) };
      } catch (e) {
        return { ids: [], error: String(e && e.message || e) };
      }
    },

    // ---- page tools (drawn in the page, so a DevTools panel can use them too)
    highlight: p => { page.highlight(p.id == null ? null : p.id); return { ok: true }; },
    'pick.start': () => { page.pickStart(); return { ok: true }; },
    'pick.stop': () => { page.pickStop(); return { ok: true }; },

    // ---- source files
    'source.locate': p => {
      let className = p.className;
      if (!className && p.id != null) { className = cmpById(p.id).$className; }
      return source.locate({ className, member: p.member });
    },
    'source.open': p => source.open(p),
    // Writes a primitive value into the app's source file (preview with dryRun first).
    'source.save': p => {
      const edit = p.edit || {};
      const file = p.file || (edit.target === 'class' ? source.classPath(edit.className) : null);
      if (!file) { throw new Error('No source file is known for this value.'); }
      return source.save({ file, edit, value: p.value, dryRun: !!p.dryRun, version: p.version });
    },

    // ---- view models
    'viewmodel.get': p => getViewModelInfo(cmpById(p.id), { refFor }),
    'viewmodel.set': p => {
      const vm = byRef(p.ref, o => o.isViewModel, 'view model');
      vm.set(String(p.path), p.value);
      if (typeof vm.notify === 'function') { vm.notify(); }
      return { ok: true };
    },

    // ---- stores / records
    'stores.list': () => ({ stores: listStores(Ext, refFor) }),
    'store.records': p => getStoreRecords(byRef(p.ref, o => o.isStore, 'store'), refFor, p.start, p.limit),
    'record.get': p => recordSummary(byRef(p.ref, o => o.isModel, 'record'), refFor),
    'record.set': p => {
      byRef(p.ref, o => o.isModel, 'record').set(String(p.field), p.value);
      return { ok: true };
    },

    // ---- where a component was declared / created
    'component.origin': p => origins.origin(cmpById(p.id)),
    'origin.capture': p => origins.setCapturing(p.on),
    'origin.state': () => origins.state(),

    // ---- application, routes, controllers
    'app.get': () => getAppInfo(Ext),
    'route.go': p => goToRoute(Ext, p.token),

    // ---- network (Ext.Ajax / proxy requests)
    'network.start': () => network.start(),
    'network.stop': () => network.stop(),
    'network.state': () => network.state(),

    // ---- performance
    'perf.start': () => perf.start(),
    'perf.stop': () => perf.stop(),
    'perf.state': () => perf.state(),

    // ---- app theme (for the inspector's "App" theme)
    'theme.get': () => readAppTheme(Ext, win),

    // ---- events
    'events.start': () => recorder.start(),
    'events.stop': () => recorder.stop(),
    'events.state': () => recorder.state()
  };

  const stopWatching = watchRegistry(Ext, change => emit('tree.changed', change),
    Object.assign({ onRegister: c => { origins.capture(c); recorder.trackComponent(c); } }, watchOptions));

  return {
    env,
    commands: Object.keys(commands),
    // Always resolves to a response message; never rejects.
    handle(req) {
      const base = { type: 'response', id: req && req.id };
      const fn = req && commands[req.command];
      const fail = e => Object.assign(base, { error: { message: String(e && e.message || e) } });
      if (!fn) { return Promise.resolve(fail(`Unknown command "${req && req.command}"`)); }
      try {
        return Promise.resolve(fn(req.payload || {})).then(result => Object.assign(base, { result }), fail);
      } catch (e) {
        return Promise.resolve(fail(e));
      }
    },
    subscribe(fn) {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    emit,
    dispose() {
      stopWatching();
      recorder.dispose();
      network.dispose();
      perf.dispose();
      page.dispose();
      subscribers.clear();
    }
  };
}

module.exports = { createAgent, AGENT_VERSION };
