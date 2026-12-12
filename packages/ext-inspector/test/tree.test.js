'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createFakeExt } = require('./fake-ext');
const { getTree, getPath } = require('../src/tree');

function shape(nodes) {
  return nodes.map(n => (n.children && n.children.length ? { [n.id]: shape(n.children) } : n.id));
}

for (const toolkit of ['classic', 'modern']) {
  test(`${toolkit}: nests children under parents, in container order`, () => {
    const { Ext, create } = createFakeExt({ toolkit });
    const vp = create({ id: 'vp', xtype: 'viewport' });
    const b = create({ id: 'b' });   // registered before a...
    const a = create({ id: 'a' });
    vp.add(a);                       // ...but container order is a, b
    vp.add(b);
    a.add(create({ id: 'a1', xtype: 'button', text: 'Save' }));
    create({ id: 'tip', xtype: 'tooltip' }); // unparented -> root

    const tree = getTree(Ext);
    assert.equal(tree.total, 5);
    assert.deepEqual(shape(tree.roots), [{ vp: [{ a: ['a1'] }, 'b'] }, 'tip']);
    const a1 = tree.roots[0].children[0].children[0];
    assert.equal(a1.label, 'Save');
    assert.equal(a1.xtype, 'button');
    assert.equal(tree.roots[0].childCount, 2);
  });
}

test('classic floating components attach to floatParent', () => {
  const { Ext, create } = createFakeExt({ toolkit: 'classic' });
  const panel = create({ id: 'p' });
  create({ id: 'menu', floatParent: panel });
  assert.deepEqual(shape(getTree(Ext).roots), [{ p: ['menu'] }]);
});

test('internal widgets (plugins, scroll indicators) attach to their owner and are flagged', () => {
  const { Ext, create } = createFakeExt();
  const grid = create({ id: 'grid', xtype: 'grid' });
  const plugin = create({ id: 'resizer', xtype: null });
  plugin.xtype = undefined;
  plugin.cmp = grid;
  const bar = create({ id: 'bar' });
  bar.xtype = undefined;
  bar._scroller = { component: grid };
  const tree = getTree(Ext);
  assert.deepEqual(shape(tree.roots), [{ grid: ['resizer', 'bar'] }]);
  assert.equal(tree.roots[0].internal, false);
  assert.equal(tree.roots[0].children[0].internal, true);
});

test('labels are plain text: tags stripped, entities decoded, blank placeholders dropped', () => {
  const { Ext, create } = createFakeExt();
  create({ id: 'a', text: '&#160;' });               // classic placeholder text
  create({ id: 'b', text: '<b>Q&amp;A</b>&nbsp;list' });
  const c = create({ id: 'c', text: 'Fallback &#x2713;' });
  c.title = '&#160;';                                  // blank title falls through to text
  const labels = getTree(Ext).roots.map(n => n.label);
  assert.deepEqual(labels, [null, 'Q&A list', 'Fallback ✓']);
});

test('null-returning accessors are coerced to booleans', () => {
  const { Ext, create } = createFakeExt();
  const c = create({ id: 'c' });
  c.isDisabled = () => null;
  c.isHidden = () => undefined;
  const n = getTree(Ext).roots[0];
  assert.equal(n.disabled, false);
  assert.equal(n.hidden, false);
});

test('destroyed components are skipped', () => {
  const { Ext, create } = createFakeExt();
  const p = create({ id: 'p' });
  const c = p.add(create({ id: 'c' }));
  c.destroyed = true;
  assert.deepEqual(shape(getTree(Ext).roots), ['p']);
});

test('depth limit keeps childCount for lazy loading; rootId selects a subtree', () => {
  const { Ext, create } = createFakeExt();
  const p = create({ id: 'p' });
  const c = p.add(create({ id: 'c' }));
  c.add(create({ id: 'g' }));

  const shallow = getTree(Ext, { depth: 1 });
  assert.equal(shallow.roots[0].children[0].id, 'c');
  assert.equal(shallow.roots[0].children[0].children, undefined);
  assert.equal(shallow.roots[0].children[0].childCount, 1);

  assert.deepEqual(shape(getTree(Ext, { rootId: 'c' }).roots), [{ c: ['g'] }]);
  assert.deepEqual(getTree(Ext, { rootId: 'nope' }).roots, []);
});

test('parent cycles are broken instead of looping forever', () => {
  const { Ext, create } = createFakeExt({ toolkit: 'classic' });
  const a = create({ id: 'a' });
  const b = create({ id: 'b' });
  a.ownerCt = b;
  b.ownerCt = a;
  const tree = getTree(Ext);
  assert.equal(tree.total, 2);
  assert.equal(tree.roots.length, 1);
});

test('getPath returns ancestors root-first', () => {
  const { Ext, create } = createFakeExt();
  const p = create({ id: 'p' });
  const c = p.add(create({ id: 'c' }));
  c.add(create({ id: 'g' }));
  assert.deepEqual(getPath(Ext, 'g'), ['p', 'c']);
  assert.equal(getPath(Ext, 'missing'), null);
});
