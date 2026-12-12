'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { createOpenInEditorMiddleware, resolveInside, install, ENDPOINT } = require('../src/server');

function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xi-'));
  fs.mkdirSync(path.join(root, 'app/view'), { recursive: true });
  fs.writeFileSync(path.join(root, 'app/view/Main.js'), "Ext.define('A.view.Main', {});\n");
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'xo-'));
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'x');
  fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'link.txt'));
  return { root, outside };
}

function call(mw, { method = 'POST', url = ENDPOINT, headers = { 'x-ext-inspector': '1' }, body }) {
  return new Promise(resolve => {
    const req = new EventEmitter();
    Object.assign(req, { method, url, headers, destroy() {} });
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(text) { resolve({ status: this.statusCode, text, next: false }); } };
    mw(req, res, () => resolve({ next: true }));
    process.nextTick(() => {
      if (body !== undefined) { req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))); }
      req.emit('end');
    });
  });
}

test('resolveInside confines files to the project root (traversal, symlinks, dirs)', () => {
  const { root } = project();
  assert.equal(resolveInside(root, 'app/view/Main.js'), fs.realpathSync(path.join(root, 'app/view/Main.js')));
  assert.equal(resolveInside(root, '/app/view/Main.js?_dc=123'), fs.realpathSync(path.join(root, 'app/view/Main.js')));
  assert.equal(resolveInside(root, '../../etc/passwd'), null);
  assert.equal(resolveInside(root, 'link.txt'), null, 'symlink escaping the root is rejected');
  assert.equal(resolveInside(root, 'app/view'), null, 'directories are rejected');
  assert.equal(resolveInside(root, 'missing.js'), null);
  assert.equal(resolveInside(root, ''), null);
  assert.equal(resolveInside(root, 'a\0b'), null);
});

test('middleware: only POST with the custom header, and only project files', async () => {
  const { root } = project();
  const launched = [];
  const mw = createOpenInEditorMiddleware({ root, launch: (spec) => launched.push(spec), log: null });

  assert.deepEqual(await call(mw, { url: '/other' }), { next: true });
  assert.equal((await call(mw, { method: 'GET' })).status, 405);
  assert.equal((await call(mw, { headers: {} , body: { file: 'app/view/Main.js' } })).status, 403);
  assert.equal((await call(mw, { body: '{not json' })).status, 400);
  assert.equal((await call(mw, { body: { file: '../outside.js' } })).status, 404);
  assert.equal(launched.length, 0);

  const ok = await call(mw, { body: { file: 'app/view/Main.js', line: 7, column: 3 } });
  assert.equal(ok.status, 204);
  assert.deepEqual(launched, [`${fs.realpathSync(path.join(root, 'app/view/Main.js'))}:7:3`]);
});

test('middleware reports editor launch failures', async () => {
  const { root } = project();
  const mw = createOpenInEditorMiddleware({ root, launch: (spec, editor, onError) => onError(spec, 'no editor found'), log: null });
  const res = await call(mw, { body: { file: 'app/view/Main.js' } });
  assert.equal(res.status, 500);
  assert.match(res.text, /no editor found/);
});

test('install() prepends to webpack-dev-server middlewares', () => {
  const list = [{ name: 'existing' }];
  const out = install(list, { root: os.tmpdir() });
  assert.equal(out, list);
  assert.equal(out[0].name, 'ext-inspector-open-in-editor');
  assert.equal(typeof out[0].middleware, 'function');
  assert.throws(() => install([], {}), /needs \{ root \}/);
});
