'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { planEdit, applyEdit, formatValue, SaveError } = require('../src/server/savesource');
const { createSaveMiddleware, SAVE_ENDPOINT } = require('../src/server');

const SRC = [
  "// People grid",
  "Ext.define('App.view.People', {",
  "    extend: 'Ext.grid.Grid',",
  "    xtype: 'people',",
  "    title: 'People', // shown in the header",
  "    pageSize: 25,",
  "    offset: -4,",
  "    striped: true,",
  "    emptyText: null,",
  "    width: 100 * 2,",
  "    config: { rowLines: false },",
  "    items: [",
  "        { xtype: 'button', reference: 'saveBtn', text: \"Save\", disabled: false },",
  "        { xtype: 'button', itemId: 'cancel', text: 'Cancel' }",
  "    ]",
  "});",
  "Ext.define('App.view.PeopleModel', {",
  "    extend: 'Ext.app.ViewModel',",
  "    data: { heading: 'Crew', count: 3, nested: { deep: 'x' } }",
  "});"
].join('\n');

const edit = (e, v, text) => { const p = planEdit(text || SRC, e, v); return { p, out: applyEdit(text || SRC, p) }; };
const cls = (path) => ({ target: 'class', className: 'App.view.People', path });

test('class property: replaces only the literal, keeping comments and quote style', () => {
  const { p, out } = edit(cls(['title']), "Crew's list");
  assert.equal(p.line, 5);
  assert.equal(p.oldRaw, "'People'");
  assert.equal(p.newRaw, "'Crew\\'s list'");
  assert.equal(p.before, "    title: 'People', // shown in the header");
  assert.equal(p.after, "    title: 'Crew\\'s list', // shown in the header");
  assert.equal(out, SRC.replace("title: 'People'", "title: 'Crew\\'s list'"));
});

test('numbers (incl. negative), booleans, null, and type changes', () => {
  assert.equal(edit(cls(['pageSize']), 50).out.includes('pageSize: 50,'), true);
  assert.equal(edit(cls(['offset']), 8).out.includes('offset: 8,'), true, 'negative literal replaced as a whole');
  assert.equal(edit(cls(['striped']), false).out.includes('striped: false,'), true);
  assert.equal(edit(cls(['emptyText']), 'Nothing here').out.includes("emptyText: 'Nothing here',"), true);
  assert.equal(edit(cls(['pageSize']), null).out.includes('pageSize: null,'), true);
});

test('config blocks are searched for single-name paths', () => {
  const { p } = edit(cls(['rowLines']), true);
  assert.equal(p.line, 11);
  assert.equal(p.after, '    config: { rowLines: true },');
});

test('nested paths (view model data)', () => {
  const vm = path => ({ target: 'class', className: 'App.view.PeopleModel', path });
  assert.equal(edit(vm(['data', 'heading']), 'Bridge').p.after, "    data: { heading: 'Bridge', count: 3, nested: { deep: 'x' } }");
  assert.equal(edit(vm(['data', 'nested', 'deep']), 'y').p.after, "    data: { heading: 'Crew', count: 3, nested: { deep: 'y' } }");
});

test('declaration target: finds the object by the matched key position', () => {
  // reference: 'saveBtn' starts at line 13, column 30 (1-based)
  const line13 = SRC.split('\n')[12];
  const at = { line: 13, column: line13.indexOf('reference') + 1 };
  const { p } = edit({ target: 'declaration', at, path: ['text'] }, 'Store');
  assert.equal(p.newRaw, '"Store"', 'double quotes preserved');
  assert.equal(p.after, "        { xtype: 'button', reference: 'saveBtn', text: \"Store\", disabled: false },");
  const at14 = { line: 14, column: SRC.split('\n')[13].indexOf('itemId') + 1 };
  assert.equal(edit({ target: 'declaration', at: at14, path: ['text'] }, 'Close').p.line, 14);
});

test('refuses instead of guessing', () => {
  const code = fn => { try { fn(); } catch (e) { assert.ok(e instanceof SaveError); return e.code; } return 'no-error'; };
  assert.equal(code(() => planEdit(SRC, cls(['width']), 5)), 'expression', 'expressions are not overwritten');
  assert.equal(code(() => planEdit(SRC, cls(['missing']), 1)), 'not-found');
  assert.equal(code(() => planEdit(SRC, { target: 'class', className: 'App.Nope', path: ['x'] }, 1)), 'not-found');
  assert.equal(code(() => planEdit(SRC, cls(['title']), { a: 1 })), 'value');
  assert.equal(code(() => planEdit(SRC, cls(['title']), NaN)), 'value');
  assert.equal(code(() => planEdit(SRC, { target: 'declaration', at: { line: 13, column: 2 }, path: ['text'] }, 'x')), 'not-found');
  assert.equal(code(() => planEdit('Ext.define(', cls(['title']), 'x')), 'parse');
  const dup = "Ext.define('A', { t: 'a', t: 'b' });";
  assert.equal(code(() => planEdit(dup, { target: 'class', className: 'A', path: ['t'] }, 'c')), 'ambiguous');
  const twice = "Ext.define('A', { t: 'a' }); Ext.define('A', { t: 'b' });";
  assert.equal(code(() => planEdit(twice, { target: 'class', className: 'A', path: ['t'] }, 'c')), 'ambiguous');
  const tpl = "Ext.define('A', { t: `a` });";
  assert.equal(code(() => planEdit(tpl, { target: 'class', className: 'A', path: ['t'] }, 'c')), 'expression');
  const fnBody = "Ext.define('A', function () { return { t: 'a' }; });";
  assert.equal(code(() => planEdit(fnBody, { target: 'class', className: 'A', path: ['t'] }, 'c')), 'unsupported');
  assert.equal(code(() => planEdit(SRC, { target: 'class', className: 'App.view.People', path: [] }, 'c')), 'request');
});

test('CRLF files keep their line endings; unchanged values are detected', () => {
  const crlf = SRC.replace(/\n/g, '\r\n');
  const { p, out } = edit(cls(['title']), 'Crew', crlf);
  assert.equal(p.after, "    title: 'Crew', // shown in the header");
  assert.equal(out.split('\r\n').length, crlf.split('\r\n').length);
  assert.equal(out.replace(/\r\n/g, '').includes('\n'), false, 'no bare LF introduced');
  assert.equal(planEdit(SRC, cls(['pageSize']), 25).unchanged, true);
});

test('formatValue escapes for the target quote style', () => {
  assert.equal(formatValue('a\\b', "'x'"), "'a\\\\b'");
  assert.equal(formatValue('say "hi"', '"x"'), '"say \\"hi\\""');
  assert.equal(formatValue('line1\nline2\ttab', "'x'"), "'line1\\nline2\\ttab'");
  assert.equal(formatValue(-0, '0'), '0');
  assert.equal(formatValue(1.5, '0'), '1.5');
});

// ---------------------------------------------------------------- endpoint
function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xs-'));
  fs.mkdirSync(path.join(root, 'app/view'), { recursive: true });
  fs.mkdirSync(path.join(root, 'node_modules/lib'), { recursive: true });
  fs.writeFileSync(path.join(root, 'app/view/People.js'), SRC);
  fs.writeFileSync(path.join(root, 'app/view/notes.txt'), 'x');
  fs.writeFileSync(path.join(root, 'node_modules/lib/x.js'), SRC);
  return root;
}

function call(mw, body, headers) {
  return new Promise(resolve => {
    const req = new EventEmitter();
    Object.assign(req, { method: 'POST', url: SAVE_ENDPOINT, headers: headers || { 'x-ext-inspector': '1' }, destroy() {} });
    const res = { statusCode: 200, setHeader() {}, end(text) { resolve({ status: this.statusCode, body: JSON.parse(text) }); } };
    mw(req, res, () => resolve({ next: true }));
    process.nextTick(() => { req.emit('data', Buffer.from(JSON.stringify(body))); req.emit('end'); });
  });
}

test('endpoint: preview, then write with the preview version; conflicts and restrictions', async () => {
  const root = project();
  const file = path.join(root, 'app/view/People.js');
  const mw = createSaveMiddleware({ root, log: null });
  const body = { file: 'app/view/People.js', edit: cls(['title']), value: 'Crew' };

  const preview = await call(mw, Object.assign({ dryRun: true }, body));
  assert.equal(preview.status, 200);
  assert.equal(preview.body.after, "    title: 'Crew', // shown in the header");
  assert.equal(fs.readFileSync(file, 'utf8'), SRC, 'preview does not write');

  assert.equal((await call(mw, Object.assign({ version: 'stale' }, body))).status, 409, 'wrong version refused');

  const saved = await call(mw, Object.assign({ version: preview.body.version }, body));
  assert.equal(saved.status, 200);
  assert.equal(saved.body.ok, true);
  assert.equal(fs.readFileSync(file, 'utf8'), SRC.replace("title: 'People'", "title: 'Crew'"));
  assert.deepEqual(fs.readdirSync(path.dirname(file)).filter(f => f.endsWith('.tmp')), [], 'no temp files left');

  // The old preview's version is now stale.
  assert.equal((await call(mw, Object.assign({ version: preview.body.version }, body, { value: 'Other' }))).status, 409);

  assert.equal((await call(mw, Object.assign({}, body, { file: 'node_modules/lib/x.js', dryRun: true }))).status, 403);
  assert.equal((await call(mw, Object.assign({}, body, { file: 'app/view/notes.txt', dryRun: true }))).status, 403);
  assert.equal((await call(mw, Object.assign({}, body, { file: '../../etc/passwd', dryRun: true }))).status, 404);
  assert.equal((await call(mw, Object.assign({}, body, { dryRun: true }), {})).status, 403, 'header required');
  const bad = await call(mw, Object.assign({}, body, { edit: cls(['width']), dryRun: true }));
  assert.equal(bad.status, 422);
  assert.equal(bad.body.code, 'expression');
});
