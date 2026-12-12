'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('vm');
const { createFakeExt } = require('./fake-ext');
const { createAgent } = require('../src/agent');
const { installHook, createClient } = require('../src/protocol');
const { createRemoteHook } = require('../src/extension/bridge');

// A sandboxed "page": the bridge source runs here exactly as inspectedWindow.eval would run it.
function page() {
  // The bridge retries for up to a minute when no agent exists; don't let those
  // page timers keep the test process alive.
  const unref = t => { if (t && t.unref) { t.unref(); } return t; };
  const ctx = vm.createContext({
    setInterval: (fn, ms) => unref(setInterval(fn, ms)),
    setTimeout: (fn, ms) => unref(setTimeout(fn, ms)),
    clearInterval, JSON
  });
  ctx.window = ctx;
  return { ctx, evalInPage: expr => Promise.resolve().then(() => vm.runInContext(expr, ctx)) };
}

test('remote hook: requests and events flow through the eval bridge', async () => {
  const { ctx, evalInPage } = page();
  const fake = createFakeExt();
  const agent = createAgent({ Ext: fake.Ext, window: ctx, watchOptions: { delay: 5 } });
  installHook(ctx, agent);
  let attached = 0;
  const hook = createRemoteHook({ evalInPage, pollMs: 5, onAttached: () => attached++ });
  const client = createClient(hook);

  fake.create({ id: 'vp', xtype: 'viewport' });
  const hello = await client.request('hello');
  assert.equal(hello.protocol, 1);
  const tree = await client.request('tree.get');
  assert.deepEqual(tree.roots.map(r => r.id), ['vp']);

  const changes = [];
  client.on('tree.changed', p => changes.push(p));
  fake.create({ id: 'late' });
  await new Promise(r => setTimeout(r, 60));
  assert.deepEqual(changes, [{ added: ['late'], removed: [] }]);
  assert.equal(attached, 1);

  await assert.rejects(client.request('component.get', { id: 'ghost' }), /No live component/);
  hook.stop();
  agent.dispose();
});

test('remote hook: waits for an agent that appears after the panel connects', async () => {
  const { ctx, evalInPage } = page();
  const hook = createRemoteHook({ evalInPage, pollMs: 5 });
  const client = createClient(hook);
  await hook.ready;
  // The app (and agent) finish loading later.
  const fake = createFakeExt();
  const agent = createAgent({ Ext: fake.Ext, window: ctx });
  installHook(ctx, agent);
  await new Promise(r => setTimeout(r, 350)); // bridge retries every 250 ms
  const hello = await client.request('hello');
  assert.equal(hello.ext.version, '8.1.0');
  hook.stop();
  agent.dispose();
});

test('remote hook: clear error when the page has no agent', async () => {
  const { evalInPage } = page();
  const hook = createRemoteHook({ evalInPage, pollMs: 5 });
  const client = createClient(hook);
  await assert.rejects(client.request('hello'), /agent not found on this page/);
  hook.stop();
});

test('bridge is installed once per page', async () => {
  const { evalInPage } = page();
  const { BRIDGE_SOURCE } = require('../src/extension/bridge');
  assert.equal(await evalInPage(BRIDGE_SOURCE), 'installed');
  assert.equal(await evalInPage(BRIDGE_SOURCE), 'exists');
});
