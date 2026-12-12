'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createFakeExt, makeClass } = require('./fake-ext');
const { createAgent } = require('../src/agent');
const { installHook, createClient, HOOK_NAME } = require('../src/protocol');
const { detect, compareVersions } = require('../src/env');
const { boot } = require('../src/boot');

function setup(options) {
  const fake = createFakeExt(options);
  const win = {};
  const agent = createAgent({ Ext: fake.Ext, window: win, watchOptions: { delay: 5 } });
  const hook = installHook(win, agent);
  return Object.assign(fake, { win, agent, hook, client: createClient(hook) });
}

test('env detection and version gate', () => {
  assert.equal(compareVersions('8.1.0', '8.1'), 0);
  assert.equal(compareVersions('8.0.9', '8.1.0'), -1);
  assert.equal(compareVersions('10.0', '8.1.0'), 1);
  const modern = detect(createFakeExt({ version: '8.1.0' }).Ext);
  assert.equal(modern.supported, true);
  assert.equal(modern.usable, true);
  assert.equal(modern.toolkit, 'modern');
  const old = detect(createFakeExt({ version: '7.9.0', toolkit: 'classic' }).Ext);
  assert.equal(old.supported, false);
  assert.equal(old.usable, true, 'older versions still run in best-effort mode');
  assert.match(old.warnings[0], /best-effort/);
});

test('hello / tree.get / query over the hook', async () => {
  const { create, client, hook, win } = setup();
  assert.equal(win[HOOK_NAME], hook);
  const vp = create({ id: 'vp', xtype: 'viewport' });
  vp.add(create({ id: 'btn', xtype: 'button' }));

  const hello = await client.request('hello');
  assert.equal(hello.protocol, 1);
  assert.equal(hello.ext.version, '8.1.0');

  const tree = await client.request('tree.get');
  assert.equal(tree.roots[0].id, 'vp');
  assert.equal(tree.roots[0].children[0].id, 'btn');

  assert.deepEqual(await client.request('query', { selector: 'button' }), { ids: ['btn'] });
  const bad = await client.request('query', { selector: '[[bad' });
  assert.deepEqual(bad.ids, []);
  assert.match(bad.error, /Invalid ComponentQuery/);
});

test('component.get reads configs without calling getters', async () => {
  const fake = setup();
  let getterCalls = 0;
  const Panel = makeClass('Ext.Panel', { title: 1, store: 1, collapsed: 1, defaults: 1, cls: 1 },
    { title: null, store: null, collapsed: false, defaults: {}, cls: ['x-panel'] }, fake.BaseClass);
  const p = fake.create({ id: 'p', className: 'Ext.Panel', self: Panel, title: 'People', initialConfig: { title: 'People' } });
  p._defaults = {};            // per-instance copy of an equal default
  p._cls = ['x-panel', 'mine']; // genuinely changed
  p.getStore = () => { getterCalls++; return {}; };

  const d = await fake.client.request('component.get', { id: 'p' });
  assert.equal(getterCalls, 0);
  assert.deepEqual(d.classes, ['Ext.Panel', 'Ext.Component']);
  const title = d.configs.find(c => c.name === 'title');
  assert.equal(title.value, 'People');
  assert.equal(title.isDefault, false);
  assert.deepEqual(d.configs.filter(c => !c.isDefault).map(c => c.name).sort(), ['cls', 'title']);
  assert.equal(d.configs.find(c => c.name === 'defaults').isDefault, true, 'equal copies of object defaults are not "changed"');
  assert.equal(title.setOnInstance, true);
  assert.equal(title.defaultFrom, 'Ext.Panel');
  assert.equal(d.configs.find(c => c.name === 'hidden').defaultFrom, 'Ext.Component');
  assert.deepEqual(d.configs.slice(0, 2).map(c => c.name), ['title', 'cls'],
    'instance-set first, then runtime-changed');
  assert.equal(d.configs.find(c => c.name === 'collapsed').isDefault, true);
  assert.ok(d.configs.find(c => c.name === 'hidden'), 'configs inherited from the superclass are included');
  assert.equal(d.initialConfig.title, 'People');
  assert.deepEqual(d.path, []);
});

test('app-class defaults are attributed to the app class and rank above runtime changes', async () => {
  const fake = setup();
  const Grid = makeClass('Ext.grid.Grid', { columns: 1, store: 1, emptyText: 1 },
    { columns: null, store: null, emptyText: null }, fake.BaseClass);
  const cols = [{ text: 'Name' }];
  const MyGrid = makeClass('MyApp.view.People', {}, { columns: cols }, Grid);
  const g = fake.create({ id: 'g', className: 'MyApp.view.People', self: MyGrid });
  g._columns = cols;
  g._emptyText = 'runtime';
  const d = await fake.client.request('component.get', { id: 'g' });
  const columns = d.configs.find(c => c.name === 'columns');
  assert.equal(columns.defaultFrom, 'MyApp.view.People');
  assert.equal(columns.appClass, true);
  assert.equal(columns.isDefault, true);
  assert.deepEqual(d.configs.slice(0, 2).map(c => c.name), ['columns', 'emptyText']);
});

test('appMembers lists plain class-body data from app classes only', async () => {
  const fake = setup();
  const Base = fake.makeClass('Ext.panel.Panel', {}, {}, fake.BaseClass);
  Base.prototype = { frameworkProp: 1 };
  const App = fake.makeClass('MyApp.view.List', {}, {}, Base);
  App.prototype = Object.assign(Object.create(Base.prototype), {
    xtype: 'mylist', heading: 'People', columns: [{ text: 'Name' }], onTap() {}, $private: 1, hidden: true,
    _hidden: false, classClsList: ['x'] // modern: cached config default + generated field
  });
  const c = fake.create({ id: 'l', className: 'MyApp.view.List', self: App });
  c.heading = 'People (3)'; // current instance value wins over the prototype
  const d = await fake.client.request('component.get', { id: 'l' });
  assert.deepEqual(d.appMembers.map(m => m.name), ['columns', 'heading'],
    'skips functions, $-private, class plumbing (xtype), framework props, and configs (hidden, title)');
  const heading = d.appMembers.find(m => m.name === 'heading');
  assert.equal(heading.value, 'People (3)');
  assert.equal(heading.declared, 'People', 'declared value is kept when the instance value differs');
  assert.equal(d.appMembers.find(m => m.name === 'columns').declared, undefined);
  assert.equal(d.appMembers[0].declaredBy, 'MyApp.view.List');
});

test('errors come back as error responses, not exceptions', async () => {
  const { client } = setup();
  await assert.rejects(client.request('component.get', { id: 'ghost' }), /No live component/);
  await assert.rejects(client.request('nope'), /Unknown command/);
});

test('component.inspect exposes $ext', async () => {
  const { create, client, win } = setup();
  const c = create({ id: 'x' });
  await client.request('component.inspect', { id: 'x' });
  assert.equal(win.$ext, c);
});

test('tree.changed batches registrations and nets out create+destroy', async () => {
  const { create, destroy, client, agent } = setup();
  const events = [];
  client.on('tree.changed', e => events.push(e));
  const keep = create({ id: 'keep' });
  const temp = create({ id: 'temp' });
  destroy(temp);
  await new Promise(r => setTimeout(r, 30));
  assert.deepEqual(events, [{ added: ['keep'], removed: [] }]);
  destroy(keep);
  await new Promise(r => setTimeout(r, 30));
  assert.deepEqual(events[1], { added: [], removed: ['keep'] });
  agent.dispose();
});

test('default timers are not called with a foreign `this` (browser "Illegal invocation")', async () => {
  const realSetTimeout = global.setTimeout;
  // Emulate window.setTimeout, which throws when invoked as a method of another object.
  global.setTimeout = function (fn, ms) {
    if (this !== undefined && this !== globalThis) { throw new TypeError('Illegal invocation'); }
    return realSetTimeout(fn, ms);
  };
  try {
    const fake = createFakeExt();
    const agent = createAgent({ Ext: fake.Ext, window: {} }); // no watchOptions: real defaults
    const events = [];
    agent.subscribe(e => events.push(e));
    fake.create({ id: 'n' });
    await new Promise(r => realSetTimeout(r, 150));
    assert.deepEqual(events.map(e => e.payload), [{ added: ['n'], removed: [] }]);
    agent.dispose();
  } finally {
    global.setTimeout = realSetTimeout;
  }
});

test('dispose restores ComponentManager', () => {
  const fake = createFakeExt();
  const { register, unregister } = fake.Ext.ComponentManager;
  const agent = createAgent({ Ext: fake.Ext, window: {} });
  assert.notEqual(fake.Ext.ComponentManager.register, register);
  agent.dispose();
  assert.equal(fake.Ext.ComponentManager.register, register);
  assert.equal(fake.Ext.ComponentManager.unregister, unregister);
});

test('messages are JSON-cloned across the hook', async () => {
  const { create, client } = setup();
  create({ id: 'x' });
  const t1 = await client.request('tree.get');
  t1.roots[0].id = 'mutated';
  const t2 = await client.request('tree.get');
  assert.equal(t2.roots[0].id, 'x');
});

test('boot: installs hook once, honours runtime opt-out', async () => {
  const fake = createFakeExt();
  const win = { Ext: fake.Ext };
  boot(win, { log: false });
  assert.ok(win[HOOK_NAME]);
  const first = win[HOOK_NAME];
  boot(win, { log: false });
  assert.equal(win[HOOK_NAME], first);

  const off = { Ext: createFakeExt().Ext, localStorage: { getItem: k => (k === 'ext-inspector' ? 'off' : null) } };
  boot(off, { log: false });
  assert.equal(off[HOOK_NAME], undefined);
});
