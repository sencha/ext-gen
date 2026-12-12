'use strict';

// Dev-server side of "open in editor". The generated webpack.config.js installs
// this into webpack-dev-server (development builds with the inspector only):
//
//   devServer: { setupMiddlewares: (middlewares) =>
//     require('@sencha/ext-inspector/server').install(middlewares, { root: __dirname }) }
//
// Safety:
//  - POST only, with a custom header. Browsers can't send either cross-origin
//    without a CORS preflight that the dev server never approves, so other
//    websites can't trigger it.
//  - The file must resolve (after following symlinks) to a regular file inside
//    the project root.
//  - The editor is launched by `launch-editor` (it detects running VS Code,
//    JetBrains IDEs, Sublime, ...; override with EXT_INSPECTOR_EDITOR or
//    LAUNCH_EDITOR).

const fs = require('fs');
const path = require('path');

const ENDPOINT = '/__ext-inspector/open-in-editor';
const SAVE_ENDPOINT = '/__ext-inspector/save-property';
const MAX_BODY = 4096;
const MAX_SAVE_BODY = 65536;

function resolveInside(root, file) {
  if (typeof file !== 'string' || !file || file.includes('\0')) { return null; }
  let realRoot;
  try { realRoot = fs.realpathSync(path.resolve(root)); } catch (e) { return null; }
  const clean = decodeURIComponent(file.split(/[?#]/)[0]).replace(/^\/+/, '');
  const candidate = path.resolve(realRoot, clean);
  let real;
  try { real = fs.realpathSync(candidate); } catch (e) { return null; }
  if (real !== realRoot && !real.startsWith(realRoot + path.sep)) { return null; }
  try { if (!fs.statSync(real).isFile()) { return null; } } catch (e) { return null; }
  return real;
}

function readJson(req, max, cb) {
  let size = 0;
  const chunks = [];
  req.on('data', c => {
    size += c.length;
    if (size > max) { cb(new Error('body too large')); req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => {
    try { cb(null, JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { cb(e); }
  });
  req.on('error', cb);
}

function createOpenInEditorMiddleware(options) {
  const opts = Object.assign({ launch: null, log: console }, options);
  if (!opts.root) { throw new Error('ext-inspector: open-in-editor needs { root }'); }
  const launch = opts.launch || require('launch-editor');
  const editor = process.env.EXT_INSPECTOR_EDITOR || undefined;

  return function extInspectorOpenInEditor(req, res, next) {
    const url = req.url || '';
    if (url !== ENDPOINT && !url.startsWith(ENDPOINT + '?')) { return next(); }
    const send = (status, text) => { res.statusCode = status; res.setHeader('Content-Type', 'text/plain'); res.end(text || ''); };
    if (req.method !== 'POST') { return send(405, 'POST only'); }
    if (req.headers['x-ext-inspector'] !== '1') { return send(403, 'missing X-Ext-Inspector header'); }

    readJson(req, MAX_BODY, (err, body) => {
      if (err) { return send(400, 'bad request'); }
      const file = resolveInside(opts.root, body.file);
      if (!file) { return send(404, 'file not found in project'); }
      const line = Math.max(1, parseInt(body.line, 10) || 1);
      const column = Math.max(1, parseInt(body.column, 10) || 1);
      let failed = null;
      launch(`${file}:${line}:${column}`, editor, (fileName, errorMessage) => {
        failed = errorMessage || 'could not launch editor';
        if (opts.log) { opts.log.warn(`[ext-inspector] could not open ${fileName}: ${failed}`); }
      });
      // launch-editor reports failures asynchronously; answer once it had a chance to.
      setTimeout(() => (failed ? send(500, failed) : send(204)), 150);
    });
  };
}

// Only app source files may be written: .js, inside the root, never node_modules.
function isEditableSource(root, file) {
  let realRoot;
  try { realRoot = fs.realpathSync(path.resolve(root)); } catch (e) { return false; }
  const rel = path.relative(realRoot, file);
  return path.extname(file) === '.js' && !rel.split(path.sep).includes('node_modules');
}

// "Save to source": POST { file, edit, value, dryRun, version }.
// dryRun returns a preview plus the file's version; the real write must send
// that version back and is refused (409) if the file changed in between.
function createSaveMiddleware(options) {
  const opts = Object.assign({ log: console }, options);
  if (!opts.root) { throw new Error('ext-inspector: save-property needs { root }'); }
  const { planEdit, applyEdit, SaveError } = require('./savesource');
  const crypto = require('crypto');

  return function extInspectorSaveProperty(req, res, next) {
    const url = req.url || '';
    if (url !== SAVE_ENDPOINT && !url.startsWith(SAVE_ENDPOINT + '?')) { return next(); }
    const send = (status, obj) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); };
    if (req.method !== 'POST') { return send(405, { error: 'POST only' }); }
    if (req.headers['x-ext-inspector'] !== '1') { return send(403, { error: 'missing X-Ext-Inspector header' }); }

    readJson(req, MAX_SAVE_BODY, (err, body) => {
      if (err) { return send(400, { error: 'bad request' }); }
      const file = resolveInside(opts.root, body.file);
      if (!file) { return send(404, { error: 'file not found in project' }); }
      if (!isEditableSource(opts.root, file)) { return send(403, { error: 'only .js app source files (not node_modules) can be edited' }); }
      let text;
      try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return send(500, { error: 'could not read the file' }); }
      const version = crypto.createHash('sha1').update(text).digest('hex');
      let plan;
      try {
        plan = planEdit(text, body.edit, body.value);
      } catch (e) {
        if (e instanceof SaveError) { return send(422, { error: e.message, code: e.code }); }
        return send(500, { error: 'could not plan the edit' });
      }
      const rel = path.relative(fs.realpathSync(path.resolve(opts.root)), file).split(path.sep).join('/');
      const result = { file: rel, line: plan.line, column: plan.column, before: plan.before, after: plan.after, oldRaw: plan.oldRaw, newRaw: plan.newRaw, unchanged: plan.unchanged };
      if (body.dryRun) { return send(200, Object.assign({ version }, result)); }
      if (body.version !== version) { return send(409, { error: 'The file changed since the preview; preview again.', code: 'conflict' }); }
      if (plan.unchanged) { return send(200, Object.assign({ ok: true }, result)); }
      // Atomic write: temp file in the same folder, same permissions, then rename.
      const tmp = file + '.ext-inspector-' + process.pid + '.tmp';
      try {
        fs.writeFileSync(tmp, applyEdit(text, plan));
        try { fs.chmodSync(tmp, fs.statSync(file).mode); } catch (e) { /* best effort */ }
        fs.renameSync(tmp, file);
      } catch (e) {
        try { fs.unlinkSync(tmp); } catch (e2) { /* ignore */ }
        return send(500, { error: 'could not write the file' });
      }
      if (opts.log) { opts.log.info(`[ext-inspector] saved ${rel}:${plan.line} (${plan.oldRaw} -> ${plan.newRaw})`); }
      return send(200, Object.assign({ ok: true }, result));
    });
  };
}

// For webpack-dev-server's setupMiddlewares(middlewares, devServer).
function install(middlewares, options) {
  middlewares.unshift(
    { name: 'ext-inspector-open-in-editor', middleware: createOpenInEditorMiddleware(options) },
    { name: 'ext-inspector-save-property', middleware: createSaveMiddleware(options) }
  );
  return middlewares;
}

module.exports = { install, createOpenInEditorMiddleware, createSaveMiddleware, resolveInside, isEditableSource, ENDPOINT, SAVE_ENDPOINT };
