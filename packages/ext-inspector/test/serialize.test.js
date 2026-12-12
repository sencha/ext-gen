'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { serialize } = require('../src/serialize');

test('primitives and special numbers', () => {
  assert.equal(serialize('a'), 'a');
  assert.equal(serialize(3), 3);
  assert.equal(serialize(true), true);
  assert.equal(serialize(null), null);
  assert.deepEqual(serialize(undefined), { $t: 'undefined' });
  assert.deepEqual(serialize(NaN), { $t: 'number', v: 'NaN' });
  assert.deepEqual(serialize(-Infinity), { $t: 'number', v: '-Infinity' });
  assert.deepEqual(serialize(-0), { $t: 'number', v: '-0' });
});

test('functions, dates, regexps', () => {
  assert.deepEqual(serialize(function onTap() {}), { $t: 'function', name: 'onTap' });
  assert.deepEqual(serialize(new Date('2026-01-02T03:04:05Z')), { $t: 'date', v: '2026-01-02T03:04:05.000Z' });
  assert.deepEqual(serialize(/a+/g), { $t: 'regexp', v: '/a+/g' });
});

test('Ext objects become references, not expansions', () => {
  const cmp = { isComponent: true, xtype: 'button', $className: 'Ext.Button', getId: () => 'b1', huge: new Array(1e5) };
  assert.deepEqual(serialize(cmp), { $t: 'component', id: 'b1', xtype: 'button', className: 'Ext.Button' });
  const store = { isStore: true, storeId: 'people', $className: 'Ext.data.Store', getCount: () => 7 };
  assert.deepEqual(serialize(store), { $t: 'store', storeId: 'people', className: 'Ext.data.Store', count: 7 });
  const rec = { isModel: true, $className: 'App.model.Person', getId: () => 42 };
  assert.deepEqual(serialize(rec), { $t: 'record', id: 42, className: 'App.model.Person' });
  const el = { id: 'ext-el-1', dom: { nodeType: 1, nodeName: 'DIV' } };
  assert.deepEqual(serialize(el), { $t: 'element', id: 'ext-el-1', tag: 'div' });
});

test('cycles are marked, shared non-cyclic refs are expanded', () => {
  const a = { name: 'a' };
  a.self = a;
  const out = serialize(a, { depth: 5 });
  assert.deepEqual(out.self, { $t: 'circular' });

  const shared = { x: 1 };
  const out2 = serialize({ p: shared, q: shared }, { depth: 5 });
  assert.deepEqual(out2, { p: { x: 1 }, q: { x: 1 } });
});

test('depth, key, item and string limits', () => {
  const out = serialize({ a: { b: { c: 1 } } }, { depth: 2 });
  assert.deepEqual(out.a.b, { $t: 'more', kind: 'object', className: null, size: 1 });

  const big = {};
  for (let i = 0; i < 5; i++) { big['k' + i] = i; }
  const o = serialize(big, { maxKeys: 3 });
  assert.equal(Object.keys(o).filter(k => k[0] === 'k').length, 3);
  assert.equal(o.$truncated, 2);

  const arr = serialize([1, 2, 3, 4], { maxItems: 2 });
  assert.deepEqual(arr, [1, 2, { $t: 'truncated', remaining: 2 }]);

  assert.deepEqual(serialize('abcdef', { maxString: 3 }), { $t: 'string', v: 'abc', length: 6 });
});

test('throwing getters do not break serialization', () => {
  const o = { ok: 1 };
  Object.defineProperty(o, 'bad', { enumerable: true, get() { throw new Error('boom'); } });
  assert.deepEqual(serialize(o), { ok: 1, bad: { $t: 'error', message: 'boom' } });
});

test('output is always JSON round-trippable', () => {
  const v = { f() {}, u: undefined, n: NaN, d: new Date(0), nested: [{ deep: { deeper: { deepest: 1 } } }] };
  const out = serialize(v, { depth: 10 });
  assert.deepEqual(JSON.parse(JSON.stringify(out)), out);
});
