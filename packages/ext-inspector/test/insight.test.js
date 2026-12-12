'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createFakeExt, makeClass } = require('./fake-ext');
const { createLayoutHook } = require('../src/layouthook');
const { createNetworkRecorder } = require('../src/network');
const { createPerfRecorder } = require('../src/perf');
const { getAppInfo, goToRoute } = require('../src/appinfo');
const { findDeclaration, parseStack, keysOf, createOriginTracker } = require('../src/origin');
const { createRefs } = require('../src/refs');

// ---------------------------------------------------------------- layout hook
test('layout hook: one wrapper for many consumers, restored when the last leaves', () => {
  const run = function () { return 'ran'; };
  const Ext = { layout: { Context: { prototype: { run } } } };
  const hook = createLayoutHook(Ext);
  const a = [];
  const b = [];
  const offA = hook.subscribe(i => a.push(i.duration));
  const offB = hook.subscribe(i => b.push(i.duration));
  assert.notEqual(Ext.layout.Context.prototype.run, run);
  assert.equal(Ext.layout.Context.prototype.run.call({}), 'ran');
  offA(); // first consumer leaves: wrapper must stay for the second
  assert.notEqual(Ext.layout.Context.prototype.run, run);
  Ext.layout.Context.prototype.run.call({});
  assert.equal(a.length, 1);
  assert.equal(b.length, 2);
  offB();
  assert.equal(Ext.layout.Context.prototype.run, run, 'original restored');
  assert.equal(createLayoutHook({}).subscribe(() => {}), null, 'modern: no layout runs');
});

// ---------------------------------------------------------------- network
function fakeAjax() {
  const listeners = {};
  return {
    on(e, fn) { (listeners[e] = listeners[e] || []).push(fn); },
    un(e, fn) { listeners[e] = (listeners[e] || []).filter(f => f !== fn); },
    fire(e, ...args) { (listeners[e] || []).forEach(fn => fn(...args)); },
    count: () => Object.values(listeners).reduce((n, l) => n + l.length, 0)
  };
}

test('network: attributes requests to stores, handles JSON responses and failures, detaches on stop', async () => {
  const Ajax = fakeAjax();
  let t = 0;
  const entries = [];
  const rec = createNetworkRecorder({ Ext: { Ajax }, emit: (e, p) => entries.push(...p.entries), refFor: createRefs().refFor, now: () => t, flushMs: 1 });
  const store = { isStore: true, $className: 'App.store.People', getStoreId: () => 'people' };
  const opts1 = { url: 'api/people', method: 'get', params: { page: 1 }, action: 'read', operation: { getInternalScope: () => store } };
  const opts2 = { url: 'api/save', jsonData: { name: 'x' } };

  Ajax.fire('beforerequest', Ajax, opts1);
  assert.equal(entries.length, 0, 'not recording yet');
  rec.start();
  Ajax.fire('beforerequest', Ajax, opts1);
  Ajax.fire('beforerequest', Ajax, opts2);
  assert.equal(rec.state().inFlight, 2);
  t = 12;
  Ajax.fire('requestcomplete', Ajax, { status: 200, responseJson: { rows: [1, 2] } }, opts1);
  Ajax.fire('requestexception', Ajax, { status: 500, statusText: 'Server Error', responseText: 'boom' }, opts2);
  await new Promise(r => setTimeout(r, 10));
  assert.equal(rec.state().inFlight, 0);
  const [a, b] = entries;
  assert.deepEqual([a.method, a.url, a.status, a.ok, a.duration, a.action, a.store.storeId, a.responseBody, a.size],
    ['GET', 'api/people', 200, true, 12, 'read', 'people', '{"rows":[1,2]}', 14]);
  assert.deepEqual(a.params, { page: 1 });
  assert.deepEqual([b.method, b.ok, b.status, b.statusText, b.requestBody, b.store], ['POST', false, 500, 'Server Error', '{"name":"x"}', null]);
  rec.stop();
  assert.equal(Ajax.count(), 0, 'listeners removed');
  assert.deepEqual(createNetworkRecorder({ Ext: {}, emit() {}, refFor() {} }).start(), { recording: false, available: false });
});

// ---------------------------------------------------------------- perf
test('perf: component growth per xtype and layout stats', () => {
  const fake = createFakeExt();
  fake.create({ id: 'a', xtype: 'panel' });
  let layoutListener = null;
  const layoutHook = { subscribe(fn) { layoutListener = fn; return () => { layoutListener = null; }; } };
  const perf = createPerfRecorder({ Ext: fake.Ext, layoutHook, intervalMs: 100000, now: () => 0 });
  perf.start();
  fake.create({ id: 'v1', xtype: 'view' });
  fake.create({ id: 'v2', xtype: 'view' });
  layoutListener({ duration: 4, layouts: 3 });
  layoutListener({ duration: 10, layouts: 7 });
  const s = perf.stop();
  assert.equal(s.total, 3);
  assert.deepEqual(s.growth, [{ xtype: 'view', start: 0, now: 2, delta: 2 }]);
  assert.deepEqual(s.layouts, { count: 2, avg: 7, max: 10, slowest: [{ t: 0, duration: 10, layouts: 7 }, { t: 0, duration: 4, layouts: 3 }] });
  assert.equal(layoutListener, null, 'layout hook released');
  assert.ok(s.samples.length >= 2);
});

// ---------------------------------------------------------------- app / routes
test('app.get: application, routes (with matching + handlers) and controllers', () => {
  const fake = createFakeExt();
  const main = fake.create({ id: 'main', xtype: 'mainview' });
  const vc = { $className: 'App.view.MainController', getView: () => main, getRoutes: () => ({ ':xtype': 'onRoute' }), getListen: () => ({}) };
  main._controller = vc;
  const added = [];
  Object.assign(fake.Ext, {
    getApplication: () => ({ $className: 'App.Application', getName: () => 'App', getMainView: () => main, getDefaultToken: () => 'home' }),
    util: { History: { getToken: () => 'people', add: t => added.push(t) } },
    route: { Router: { routes: {
      ':xtype': { _url: ':xtype', _name: ':xtype', _conditions: {}, recognize: tok => /^\w+$/.test(tok), _handlers: [{ action: 'onRoute', scope: vc, lazy: true }] },
      'user/:id': { _url: 'user/:id', recognize: tok => tok.startsWith('user/'), _handlers: [] }
    } } }
  });
  const info = getAppInfo(fake.Ext);
  assert.deepEqual(info.application, { className: 'App.Application', name: 'App', mainView: { id: 'main', xtype: 'mainview' }, defaultToken: 'home' });
  assert.equal(info.routing.token, 'people');
  assert.deepEqual(info.routing.routes.map(r => [r.url, r.matches]), [[':xtype', true], ['user/:id', false]]);
  assert.deepEqual(info.routing.routes[0].handlers[0], { action: 'onRoute', before: null, exit: null, lazy: true, single: false,
    controller: { className: 'App.view.MainController', view: { id: 'main', xtype: 'mainview' } } });
  assert.deepEqual(info.controllers.map(c => [c.kind, c.className, c.routes]), [['view', 'App.view.MainController', [':xtype']]]);
  goToRoute(fake.Ext, 'user/7');
  assert.deepEqual(added, ['user/7']);
});

// ---------------------------------------------------------------- origin
const MAIN = [
  "Ext.define('App.view.Main', {",
  "  extend: 'Ext.Panel',",
  "  items: [",
  "    { xtype: 'button', text: 'Cancel' },",
  "    { xtype: 'button', text: 'Save' },",
  "    { xtype: 'grid', reference: 'peopleGrid' },",
  "    { xtype: 'panel', itemId: 'details' }",
  "  ]",
  "});"
].join('\n');

test('findDeclaration: reference > itemId > xtype+label > xtype', () => {
  assert.deepEqual(findDeclaration(MAIN, { reference: 'peopleGrid', xtype: 'grid' }), { line: 6, column: 22, via: 'reference', ambiguous: false });
  assert.deepEqual(findDeclaration(MAIN, { itemId: 'details', xtype: 'panel' }), { line: 7, column: 23, via: 'itemId', ambiguous: false });
  assert.equal(findDeclaration(MAIN, { xtype: 'button', label: 'Save' }).via, 'xtype+label');
  // the label window is wide, but the first xtype whose window contains the label wins;
  // with distinct lines the Save button is found on line 4 or 5 - assert it isn't ambiguous
  assert.equal(findDeclaration(MAIN, { xtype: 'button', label: 'Save' }).ambiguous, false);
  assert.deepEqual(findDeclaration(MAIN, { xtype: 'button' }), { line: 4, column: 7, via: 'xtype', ambiguous: true });
  assert.equal(findDeclaration(MAIN, { xtype: 'chart' }), null);
});

test('parseStack keeps app frames only (Chrome and Firefox formats)', () => {
  const stack = [
    'Error',
    '    at Object.capture (http://localhost:1962/main.js?_dc=1:200:10)',
    '    at constructor.register (http://localhost:1962/node_modules/@sencha/ext-core/src/ComponentManager.js?_dc=1:80:5)',
    '    at constructor.mainRoute (http://localhost:1962/app/desktop/src/view/main/MainViewController.js?_dc=12:40:22)',
    '    at http://localhost:1962/app/Application.js?_dc=1:9:3',
    '    at foo (http://evil.example.com/app/x.js:1:1)',
    'onTap@http://localhost:1962/app/view/Foo.js:5:7'
  ].join('\n');
  assert.deepEqual(parseStack(stack, 'http://localhost:1962'), [
    { path: 'app/desktop/src/view/main/MainViewController.js', line: 40, column: 22, fn: 'constructor.mainRoute' },
    { path: 'app/Application.js', line: 9, column: 3, fn: null },
    { path: 'app/view/Foo.js', line: 5, column: 7, fn: 'onTap' }
  ]);
});

test('origin tracker: searches ancestor app classes, captures creation stacks only when enabled', async () => {
  const fake = createFakeExt();
  const MainCls = makeClass('App.view.Main', {}, {}, fake.BaseClass);
  const main = fake.create({ id: 'main', xtype: 'main', self: MainCls });
  const grid = main.add(fake.create({ id: 'g', xtype: 'grid', reference: 'peopleGrid' }));
  const source = { classPath: n => (n === 'App.view.Main' ? 'app/view/Main.js' : null), fetchText: async () => MAIN };
  const tracker = createOriginTracker({ Ext: fake.Ext, win: { location: { origin: 'http://localhost:1962' } }, source });

  tracker.capture(grid);
  let o = await tracker.origin(grid);
  assert.deepEqual(o.declared, { path: 'app/view/Main.js', className: 'App.view.Main', line: 6, column: 22, via: 'reference', ambiguous: false });
  assert.equal(o.created, null, 'nothing captured while off');

  tracker.setCapturing(true);
  tracker.capture(grid);
  assert.ok(tracker._stacks.has(grid));
  o = await tracker.origin(grid);
  assert.equal(o.capturing, true);
  assert.deepEqual(keysOf(grid), { reference: 'peopleGrid', itemId: null, xtype: 'grid', label: null });
});
