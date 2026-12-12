'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('../src/ui/model');

function node(id, extra, children) {
  return Object.assign({ id, xtype: 'panel', className: 'Ext.Panel', label: null, internal: false, childCount: (children || []).length, children: children || [] }, extra);
}

// vp > [main > [btn(Save), bar(internal)], side]
const roots = () => [
  node('vp', { xtype: 'viewport' }, [
    node('main', {}, [
      node('btn', { xtype: 'button', label: 'Save', reference: 'saveBtn' }),
      node('bar', { xtype: null, className: 'Ext.scroll.indicator.Bar', internal: true })
    ]),
    node('side', {})
  ]),
  node('tip', { xtype: 'tooltip' })
];

const ids = rows => rows.map(r => '  '.repeat(r.depth) + r.node.id);

test('flattenTree respects expansion and hides internal widgets by default', () => {
  const r = roots();
  assert.deepEqual(ids(m.flattenTree(r, { expanded: new Set(['vp']) })), ['vp', '  main', '  side', 'tip']);
  assert.deepEqual(ids(m.flattenTree(r, { expanded: new Set(['vp', 'main']) })), ['vp', '  main', '    btn', '  side', 'tip']);
  assert.deepEqual(ids(m.flattenTree(r, { expanded: new Set(['vp', 'main']), showInternal: true })),
    ['vp', '  main', '    btn', '    bar', '  side', 'tip']);
  const main = m.flattenTree(r, { expanded: new Set(['vp']) })[1];
  assert.equal(main.hasChildren, true);
  assert.equal(main.isOpen, false);
});

test('hidden roots go last and are not expanded by default', () => {
  const r = [
    node('msgbox', { hidden: true, floating: true }, [node('ok', { xtype: 'button' })]),
    node('main', {}, [node('a')]),
    node('tip', { hidden: true })
  ];
  const expanded = m.defaultExpanded(r, 3);
  assert.deepEqual([...expanded], ['main']);
  assert.deepEqual(ids(m.flattenTree(r, { expanded })), ['main', '  a', 'msgbox', 'tip']);
});

test('a node whose only children are internal has no twisty', () => {
  const r = [node('g', {}, [node('bar', { internal: true })])];
  assert.equal(m.flattenTree(r, {})[0].hasChildren, false);
  assert.equal(m.flattenTree(r, { showInternal: true })[0].hasChildren, true);
});

test('lazy (depth-limited) nodes still show a twisty', () => {
  const r = [{ id: 'x', childCount: 3, internal: false }];
  assert.equal(m.flattenTree(r, {})[0].hasChildren, true);
});

test('filtering shows matches plus their ancestors, fully expanded', () => {
  const rows = m.flattenTree(roots(), { match: m.textMatcher('save') });
  assert.deepEqual(ids(rows), ['vp', '  main', '    btn']);
  assert.deepEqual(rows.map(r => r.isMatch), [false, false, true]);
  assert.deepEqual(ids(m.flattenTree(roots(), { match: m.textMatcher('SAVEBTN') })), ['vp', '  main', '    btn'], 'matches reference, case-insensitive');
  assert.deepEqual(ids(m.flattenTree(roots(), { match: m.textMatcher('nope') })), []);
  assert.equal(m.textMatcher('   '), null);
  assert.deepEqual(ids(m.flattenTree(roots(), { match: m.textMatcher('indicator') })), [], 'internal nodes are not matched unless shown');
});

test('indexTree / ancestorsOf / defaultExpanded', () => {
  const idx = m.indexTree(roots());
  assert.deepEqual(m.ancestorsOf(idx, 'btn'), ['main', 'vp']);
  assert.deepEqual(m.ancestorsOf(idx, 'vp'), []);
  assert.equal(idx.get('btn').depth, 2);
  assert.deepEqual([...m.defaultExpanded(roots(), 1)], ['vp']);
  assert.deepEqual([...m.defaultExpanded(roots(), 2)].sort(), ['main', 'vp']);
});

test('preview renders every serialized tag', () => {
  assert.equal(m.preview('hi'), '"hi"');
  assert.equal(m.preview(3), '3');
  assert.equal(m.preview(null), 'null');
  assert.equal(m.preview({ $t: 'undefined' }), 'undefined');
  assert.equal(m.preview({ $t: 'function', name: 'onTap' }), 'ƒ onTap()');
  assert.equal(m.preview({ $t: 'component', id: 'b1', xtype: 'button' }), 'button #b1');
  assert.equal(m.preview({ $t: 'store', storeId: 'people', count: 4 }), 'Store "people" (4)');
  assert.equal(m.preview({ $t: 'more', kind: 'object', size: 5 }), '{… 5 keys}');
  assert.equal(m.preview([1, 2, { $t: 'truncated', remaining: 8 }]), 'Array(10)');
  assert.equal(m.preview({ a: 1, b: 'x' }), '{a: 1, b: "x"}');
  assert.equal(m.preview({ $className: 'Ext.util.Foo', a: { b: 1 } }), 'Ext.util.Foo {a: {…}}');
  assert.ok(m.preview({ long: 'x'.repeat(200) }, 30).length <= 30);
});

test('isExpandable and groupConfigs', () => {
  assert.equal(m.isExpandable({ a: 1 }), true);
  assert.equal(m.isExpandable({ $className: 'X' }), false);
  assert.equal(m.isExpandable([]), false);
  assert.equal(m.isExpandable({ $t: 'component' }), false);
  const groups = m.groupConfigs([
    { name: 'a', setOnInstance: true, appClass: true, isDefault: false },
    { name: 'b', setOnInstance: false, appClass: true, isDefault: true },
    { name: 'c', setOnInstance: false, appClass: false, isDefault: false },
    { name: 'd', setOnInstance: false, appClass: false, isDefault: true }
  ]);
  assert.deepEqual(groups.map(g => g.key + ':' + g.items.map(i => i.name).join()), ['instance:a', 'app:b', 'runtime:c', 'default:d']);
  assert.deepEqual(m.groupConfigs([]), []);
});

test('all UI modules load (syntax / dependency smoke test)', () => {
  ['../src/ui/html', '../src/ui/ValueView', '../src/ui/Details', '../src/ui/Tree', '../src/ui/App', '../src/ui/index', '../src/ui/styles', '../src/ui/Editable', '../src/ui/ViewModelSection', '../src/ui/ComponentsTab', '../src/ui/DataTab', '../src/ui/EventsTab', '../src/ui/NetworkTab', '../src/ui/AppTab', '../src/ui/PerfTab', '../src/ui/SaveToSource']
    .forEach(p => assert.ok(require(p)));
});

test('Editable.parseAs keeps the edited value type', () => {
  const { parseAs, isPrimitive } = require('../src/ui/Editable');
  assert.equal(parseAs(1, '42'), 42);
  assert.throws(() => parseAs(1, 'abc'), /Not a number/);
  assert.throws(() => parseAs(1, ''), /Not a number/);
  assert.equal(parseAs(true, 'false'), false);
  assert.throws(() => parseAs(true, 'yes'), /true or false/);
  assert.equal(parseAs('a', '123'), '123', 'strings stay strings');
  assert.equal(parseAs(null, '5'), 5);
  assert.equal(parseAs(null, 'hello'), 'hello');
  assert.equal(isPrimitive(null), true);
  assert.equal(isPrimitive({ $t: 'undefined' }), false);
});

test('resolveTheme: system / light / dark / app (with fallback)', () => {
  assert.deepEqual(m.resolveTheme('light', true, null), { cls: '', style: null, title: 'Theme: light' });
  assert.equal(m.resolveTheme('dark', false, null).cls, ' dark');
  assert.equal(m.resolveTheme('system', true, null).cls, ' dark');
  assert.equal(m.resolveTheme('system', false, null).cls, '');
  const app = { themeName: 'theme-material', background: '#fafafa', foreground: '#111', accent: '#2196f3', divider: '#e2e2e2', dark: false };
  const r = m.resolveTheme('app', true, app);
  assert.equal(r.cls, ' app');
  assert.deepEqual(r.style, { '--app-bg': '#fafafa', '--app-fg': '#111', '--app-accent': '#2196f3', '--app-line': '#e2e2e2' });
  assert.equal(m.resolveTheme('app', false, Object.assign({}, app, { dark: true })).cls, ' app dark');
  assert.match(m.resolveTheme('app', true, null).title, /could not be detected/);
  assert.equal(m.resolveTheme('app', true, null).cls, ' dark', 'falls back to the system choice');
});

test('Tree.visibleRange renders only rows in view plus overscan', () => {
  const { visibleRange, ROW_H } = require('../src/ui/Tree');
  assert.deepEqual(visibleRange(5000, 0, 400), { first: 0, last: Math.ceil(400 / ROW_H) + 12 });
  const mid = visibleRange(5000, 1000 * ROW_H, 400);
  assert.equal(mid.first, 1000 - 12);
  assert.equal(mid.last, 1000 + Math.ceil(400 / ROW_H) + 12);
  assert.deepEqual(visibleRange(3, 0, 400), { first: 0, last: 3 });
});

test('save targets: instance -> declaration, app class -> class, runtime/default/ambiguous -> none', () => {
  const { configSaveTarget, viewModelSaveTarget } = require('../src/ui/SaveToSource');
  const origin = { declared: { path: 'app/view/Main.js', line: 12, column: 9, ambiguous: false } };
  assert.deepEqual(configSaveTarget({ name: 'text', setOnInstance: true }, origin),
    { file: 'app/view/Main.js', label: 'Main.js', edit: { target: 'declaration', at: { line: 12, column: 9 }, path: ['text'] } });
  assert.equal(configSaveTarget({ name: 'text', setOnInstance: true }, { declared: Object.assign({}, origin.declared, { ambiguous: true }) }), null);
  assert.equal(configSaveTarget({ name: 'text', setOnInstance: true }, { declared: null }), null);
  assert.deepEqual(configSaveTarget({ name: 'columns', appClass: true, defaultFrom: 'App.view.People' }, null),
    { label: 'People.js', edit: { target: 'class', className: 'App.view.People', path: ['columns'] } });
  assert.equal(configSaveTarget({ name: 'x', isDefault: false }, origin), null, 'runtime values are not in the source');
  assert.deepEqual(viewModelSaveTarget({ className: 'App.view.MainModel' }, 'title').edit, { target: 'class', className: 'App.view.MainModel', path: ['data', 'title'] });
  assert.equal(viewModelSaveTarget({ className: 'Ext.app.ViewModel' }, 'title'), null, 'inline view models have no class file');
});
