'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createFakeExt, makeClass } = require('./fake-ext');
const { createAgent } = require('../src/agent');
const { installHook, createClient } = require('../src/protocol');
const { createRefs } = require('../src/refs');
const { findInSource, classPath, createSourceLocator } = require('../src/source');
const { createEventRecorder } = require('../src/events');

const SRC = [
  "Ext.define('App.view.People', {",
  "    extend: 'Ext.grid.Grid',",
  "    xtype: 'people',",
  "    store: { type: 'people' },",
  "    columns: [",
  "        { text: 'Name' }",
  "    ]",
  "});",
  "Ext.define('App.view.Other', { columns: [] });"
].join('\n');

test('findInSource: Ext.define line and member lines, scoped to the class', () => {
  assert.deepEqual(findInSource(SRC, 'App.view.People'), { line: 1, column: 1 });
  assert.deepEqual(findInSource(SRC, 'App.view.People', 'columns'), { line: 5, column: 5, member: 'columns' });
  assert.deepEqual(findInSource(SRC, 'App.view.People', 'store'), { line: 4, column: 5, member: 'store' });
  // Unknown member falls back to the define line (memberFound=false is set by locate()).
  assert.deepEqual(findInSource(SRC, 'App.view.People', 'nope'), { line: 1, column: 1 });
  assert.equal(findInSource(SRC, 'App.view.Missing'), null);
  assert.equal(findInSource(SRC, 'App.view.Other', 'columns').line, 9);
});

test('classPath: manifest first, Loader fallback', () => {
  const Ext = { manifest: { classes: { 'A.B': { idx: 1 } }, loadOrder: [{ path: 'x.js' }, { path: 'app/A/B.js' }] },
    Loader: { getPath: n => 'guess/' + n.replace(/\./g, '/') + '.js?_dc=1' } };
  assert.equal(classPath(Ext, 'A.B'), 'app/A/B.js');
  assert.equal(classPath(Ext, 'A.C'), 'guess/A/C.js');
  assert.equal(classPath({}, 'A.C'), null);
});

test('source locator fetches the file and opens via the dev server, falling back to a console link', async () => {
  const Ext = { manifest: { classes: { 'App.view.People': { idx: 0 } }, loadOrder: [{ path: 'app/view/People.js' }] } };
  const calls = [];
  const logs = [];
  let openOk = true;
  const win = {
    location: { href: 'http://localhost:1962/index.html' },
    console: { info: m => logs.push(m) },
    fetch: async (url, init) => {
      calls.push([url, init && init.method]);
      if (url === 'app/view/People.js') { return { ok: true, text: async () => SRC }; }
      return openOk ? { ok: true } : { ok: false, status: 404, statusText: 'nf', text: async () => 'not found' };
    }
  };
  const loc = createSourceLocator({ Ext, win });
  const hit = await loc.locate({ className: 'App.view.People', member: 'columns' });
  assert.deepEqual(hit, { found: true, path: 'app/view/People.js', className: 'App.view.People', line: 5, column: 5, member: 'columns', memberFound: true });
  assert.equal((await loc.locate({ className: 'Nope' })).found, false);

  assert.deepEqual(await loc.open({ path: hit.path, line: 5, column: 5 }), { opened: true, via: 'editor' });
  assert.deepEqual(calls.at(-1), ['/__ext-inspector/open-in-editor', 'POST']);
  openOk = false;
  const fb = await loc.open({ path: hit.path, line: 5, column: 5 });
  assert.equal(fb.opened, false);
  assert.equal(logs.at(-1), '[ext-inspector] http://localhost:1962/app/view/People.js:5:5');
});

test('refs: stable handles, dead objects resolve to null', () => {
  const refs = createRefs();
  const a = {};
  const h = refs.refFor(a);
  assert.equal(refs.refFor(a), h);
  assert.equal(refs.get(h), a);
  a.destroyed = true;
  assert.equal(refs.get(h), null);
  assert.equal(refs.refFor(null), undefined);
});

// --- fakes for view models / stores / records ---------------------------------
function fakeRecord(id, data) {
  return { isModel: true, $className: 'App.model.Person', getId: () => id, phantom: false, dirty: false, modified: {},
    getData() { return Object.assign({}, data); },
    set(f, v) { data[f] = v; this.dirty = true; this.modified[f] = true; } };
}

function fakeStore(storeId, records) {
  return { isStore: true, $className: 'Ext.data.Store', storeId, getStoreId: () => storeId,
    getCount: () => records.length, getTotalCount: () => records.length, isLoading: () => false,
    getRemoteSort: () => false, getRemoteFilter: () => false,
    getFilters: () => ({ getCount: () => 0 }), getSorters: () => ({ getCount: () => 1 }),
    getModel: () => ({ $className: 'App.model.Person', getFields: () => [{ name: 'name', type: { type: 'string' } }] }),
    getRange: () => records.slice(), fireEventArgs() { return true; } };
}

function setupData() {
  const fake = createFakeExt();
  const recs = [fakeRecord(1, { name: 'Jean' }), fakeRecord(2, { name: 'Data' })];
  const people = fakeStore('people', recs);
  fake.Ext.data = { StoreManager: { each: fn => [people].forEach(fn) } };
  const parentVm = { isViewModel: true, $className: 'App.view.MainModel', data: { user: 'John' },
    getData() { return this.data; }, getParent: () => null, storeInfo: {}, getFormulas: () => ({}) };
  const vmData = Object.assign(Object.create(parentVm.data), { title: 'People', count: 2 });
  const vm = { isViewModel: true, $className: 'App.view.PeopleModel', getData: () => vmData,
    getParent: () => parentVm, storeInfo: { people }, getFormulas: () => ({ label: {} }),
    get: name => (name === 'label' ? 'People (2)' : vmData[name]), set(p, v) { vmData[p] = v; }, notified: 0, notify() { this.notified++; } };
  const main = fake.create({ id: 'main', xtype: 'main' });
  main._viewModel = parentVm;
  const grid = main.add(fake.create({ id: 'grid', xtype: 'people' }));
  grid._viewModel = vm;
  grid._store = people;
  const label = grid.add(fake.create({ id: 'label', xtype: 'label', initialConfig: { bind: '{title}' } }));
  label.getBind = () => ({ value: { getValue: () => 'People' } });
  vm.getView = () => grid;
  const win = {};
  const agent = createAgent({ Ext: fake.Ext, window: win, watchOptions: { delay: 5 } });
  const client = createClient(installHook(win, agent));
  return Object.assign(fake, { client, agent, vm, people, recs, label });
}

test('viewmodel.get: inherited chain, own data only, formulas, stores and bindings', async () => {
  const { client } = setupData();
  const info = await client.request('viewmodel.get', { id: 'label' });
  assert.equal(info.inherited, true);
  assert.deepEqual(info.chain.map(v => v.className), ['App.view.PeopleModel', 'App.view.MainModel']);
  assert.deepEqual(info.chain[0].data, { title: 'People', count: 2 }, 'inherited keys are not repeated');
  assert.deepEqual(info.chain[0].owner, { id: 'grid', xtype: 'people' });
  assert.deepEqual(info.chain[0].formulas, [{ name: 'label', value: 'People (2)' }]);
  assert.equal(info.chain[0].stores[0].name, 'people');
  assert.ok(info.chain[0].stores[0].store.ref);
  assert.deepEqual(info.bindings, [{ config: 'value', descriptor: '{title}', value: 'People' }]);
  assert.equal(await client.request('viewmodel.get', { id: 'main' }).then(i => i.inherited), false);
});

test('viewmodel.set goes through vm.set and notify', async () => {
  const { client, vm } = setupData();
  const info = await client.request('viewmodel.get', { id: 'grid' });
  await client.request('viewmodel.set', { ref: info.chain[0].ref, path: 'title', value: 'Crew' });
  assert.equal(vm.getData().title, 'Crew');
  assert.equal(vm.notified, 1);
  await assert.rejects(client.request('viewmodel.set', { ref: 'r999', path: 'x', value: 1 }), /No live view model/);
});

test('stores.list / store.records / record.set', async () => {
  const { client, recs } = setupData();
  const { stores } = await client.request('stores.list');
  assert.equal(stores.length, 1);
  const s = stores[0];
  assert.equal(s.storeId, 'people');
  assert.equal(s.count, 2);
  assert.equal(s.sorters, 1);
  assert.deepEqual(s.usedBy, ['grid']);

  const page = await client.request('store.records', { ref: s.ref, start: 1, limit: 10 });
  assert.deepEqual(page.fields, [{ name: 'name', type: 'string' }]);
  assert.equal(page.start, 1);
  assert.deepEqual(page.records.map(r => r.data.name), ['Data']);

  await client.request('record.set', { ref: page.records[0].ref, field: 'name', value: 'Lore' });
  assert.equal(recs[1].getData().name, 'Lore');
  const again = await client.request('record.get', { ref: page.records[0].ref });
  assert.equal(again.dirty, true);
  assert.deepEqual(again.modified, ['name']);
});

test('component.set calls the real setter; unknown configs are errors', async () => {
  const fake = createFakeExt();
  const Btn = makeClass('Ext.Button', { text: 1 }, { text: null }, fake.BaseClass);
  const b = fake.create({ id: 'b', self: Btn });
  b.setText = function (v) { this._text = v; this.setterCalled = true; };
  const win = {};
  const client = createClient(installHook(win, createAgent({ Ext: fake.Ext, window: win })));
  await client.request('component.set', { id: 'b', name: 'text', value: 'Go' });
  assert.equal(b._text, 'Go');
  assert.equal(b.setterCalled, true);
  await assert.rejects(client.request('component.set', { id: 'b', name: 'bogus', value: 1 }), /no setBogus/);
});

test('event recorder: wraps on start, batches, restores on stop', async () => {
  const fake = createFakeExt();
  const c = fake.create({ id: 'btn', xtype: 'button' });
  const protoFire = function () { return 'fired'; };
  c.fireEventArgs = protoFire; // own method (like an instance that already had one)
  const store = fakeStore('s', []);
  fake.Ext.data = { StoreManager: { each: fn => [store].forEach(fn) } };
  const batches = [];
  const rec = createEventRecorder({ Ext: fake.Ext, emit: (e, p) => batches.push(p), refFor: createRefs().refFor, flushMs: 5 });

  assert.equal(c.fireEventArgs('tap', [c]), 'fired');
  await new Promise(r => setTimeout(r, 15));
  assert.equal(batches.length, 0, 'nothing recorded before start');

  const st = rec.start();
  assert.equal(st.recording, true);
  assert.equal(c.fireEventArgs('tap', [c, { x: 1 }]), 'fired', 'original still runs and returns');
  store.fireEventArgs('load', [store, []]);
  await new Promise(r => setTimeout(r, 15));
  const entries = batches.flatMap(b => b.entries);
  assert.deepEqual(entries.map(e => `${e.source.kind}:${e.event}`), ['component:tap', 'store:load']);
  assert.deepEqual(entries[0].args, [{ x: 1 }]);
  assert.equal(entries[0].source.id, 'btn');

  rec.stop();
  assert.equal(c.fireEventArgs, protoFire, 'own method restored');
  assert.equal(Object.prototype.hasOwnProperty.call(store, 'fireEventArgs'), true);
  assert.equal(rec.state().recording, false);
});

test('stores.list includes the source store behind wrapper stores', async () => {
  const fake = createFakeExt();
  const source = fakeStore('people', [fakeRecord(1, { name: 'a' })]);
  const group = Object.assign(fakeStore(null, []), { $className: 'Ext.dataview.GroupStore', getSource: () => source });
  fake.Ext.data = { StoreManager: { each() {} } };
  const g = fake.create({ id: 'g', xtype: 'grid' });
  g._store = group;
  const win = {};
  const client = createClient(installHook(win, createAgent({ Ext: fake.Ext, window: win })));
  const { stores } = await client.request('stores.list');
  const byClass = Object.fromEntries(stores.map(s => [s.className + ':' + (s.storeId || ''), s]));
  assert.ok(byClass['Ext.data.Store:people'], 'source store listed');
  assert.deepEqual(byClass['Ext.data.Store:people'].usedBy, ['g']);
  assert.equal(byClass['Ext.dataview.GroupStore:'].source, byClass['Ext.data.Store:people'].ref);
});

test('components created while recording are hooked before their first event', async () => {
  const fake = createFakeExt();
  fake.Ext.data = { StoreManager: { each() {} } };
  const entries = [];
  const win = {};
  // Long batching delay: the recorder must not depend on the batched tree.changed.
  const agent = createAgent({ Ext: fake.Ext, window: win, watchOptions: { delay: 10000 } });
  agent.subscribe(m => { if (m.event === 'events.batch') { entries.push(...m.payload.entries); } });
  const client = createClient(installHook(win, agent));
  await client.request('events.start');
  const c = fake.create({ id: 'late', xtype: 'panel' });
  c.fireEventArgs('initialize', [c]); // fired synchronously right after registration
  await client.request('events.stop');
  assert.deepEqual(entries.map(e => e.source.id + ':' + e.event), ['late:initialize']);
  agent.dispose();
});
