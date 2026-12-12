'use strict';

// "Save to source": computes the minimal text edit that writes a primitive
// value into an Ext JS source file. Pure (no I/O) so it can be tested in depth.
//
// Conservative by design: it uses a real JavaScript parser and refuses
// (SaveError) instead of guessing whenever the target is not unambiguous:
//   - the class / declaration / property can't be found, or is found twice
//   - the current value in the file is an expression, not a plain literal
//   - the new value is not a string, finite number, boolean or null
// Only the characters of the old literal are replaced, so comments, formatting
// and the original quote style are kept.

const acorn = require('acorn');

class SaveError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const CONFIG_BLOCKS = ['config', 'cachedConfig', 'eventedConfig'];

function parse(text) {
  const opts = { ecmaVersion: 'latest', locations: true, allowHashBang: true, allowReturnOutsideFunction: true };
  try {
    return acorn.parse(text, Object.assign({ sourceType: 'script' }, opts));
  } catch (e) {
    try {
      return acorn.parse(text, Object.assign({ sourceType: 'module' }, opts));
    } catch (e2) {
      throw new SaveError('parse', `The file could not be parsed (${e.message}).`);
    }
  }
}

// Visits every node with its parent.
function walk(node, visit, parent) {
  if (!node || typeof node.type !== 'string') { return; }
  visit(node, parent);
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end') { continue; }
    const v = node[key];
    if (Array.isArray(v)) { v.forEach(c => walk(c, visit, node)); } else if (v && typeof v.type === 'string') { walk(v, visit, node); }
  }
}

function keyName(prop) {
  if (prop.type !== 'Property' || prop.computed) { return null; }
  if (prop.key.type === 'Identifier') { return prop.key.name; }
  if (prop.key.type === 'Literal') { return String(prop.key.value); }
  return null;
}

function findProps(obj, name) {
  return obj.properties.filter(p => keyName(p) === name);
}

function single(list, what) {
  if (list.length > 1) { throw new SaveError('ambiguous', `${what} appears more than once; not saving.`); }
  return list[0] || null;
}

function findDefine(ast, className) {
  const hits = [];
  walk(ast, node => {
    if (node.type !== 'CallExpression') { return; }
    const c = node.callee;
    const isDefine = c.type === 'MemberExpression' && !c.computed && c.object.type === 'Identifier' &&
      c.object.name === 'Ext' && c.property.type === 'Identifier' && c.property.name === 'define';
    if (isDefine && node.arguments[0] && node.arguments[0].type === 'Literal' && node.arguments[0].value === className) {
      hits.push(node);
    }
  });
  const call = single(hits, `Ext.define('${className}')`);
  if (!call) { throw new SaveError('not-found', `Ext.define('${className}') was not found in this file.`); }
  const body = call.arguments[1];
  if (!body || body.type !== 'ObjectExpression') {
    throw new SaveError('unsupported', `Ext.define('${className}') does not use an object literal body.`);
  }
  return body;
}

// Resolves a property path inside an object literal. For a single-name path on
// a class body, also looks inside config / cachedConfig / eventedConfig.
function resolvePath(obj, path, lookInConfigBlocks, where) {
  let current = obj;
  for (let i = 0; i < path.length; i++) {
    const name = path[i];
    let prop = single(findProps(current, name), `"${name}"`);
    if (!prop && i === 0 && lookInConfigBlocks && path.length === 1) {
      const found = [];
      CONFIG_BLOCKS.forEach(block => {
        const b = single(findProps(current, block), `"${block}"`);
        if (b && b.value.type === 'ObjectExpression') { found.push(...findProps(b.value, name)); }
      });
      prop = single(found, `"${name}"`);
    }
    if (!prop) { throw new SaveError('not-found', `"${path.slice(0, i + 1).join('.')}" is not written in this ${i ? 'object' : where}; add it by hand.`); }
    if (i < path.length - 1) {
      if (prop.value.type !== 'ObjectExpression') { throw new SaveError('unsupported', `"${path.slice(0, i + 1).join('.')}" is not an object literal.`); }
      current = prop.value;
    } else {
      return prop;
    }
  }
  return null;
}

// The object literal that contains the property whose key starts at line/column
// (1-based column, as reported by the inspector's declaration search).
function findDeclarationObject(ast, at) {
  const hits = [];
  walk(ast, (node, parent) => {
    if (node.type === 'Property' && parent && parent.type === 'ObjectExpression' &&
        node.key.loc.start.line === at.line && node.key.loc.start.column === at.column - 1) {
      hits.push(parent);
    }
  });
  const obj = single(hits, 'The declaration');
  if (!obj) { throw new SaveError('not-found', `No property starts at line ${at.line}, column ${at.column}; the file may have changed.`); }
  return obj;
}

function isPrimitive(v) {
  return v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));
}

// The node must be a plain literal (or a negative number) to be replaced.
function assertLiteral(node, name) {
  const ok = (node.type === 'Literal' && !node.regex && node.bigint === undefined && isPrimitive(node.value)) ||
    (node.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'Literal' && typeof node.argument.value === 'number');
  if (!ok) {
    const kind = node.type === 'ObjectExpression' ? 'an object' : node.type === 'ArrayExpression' ? 'an array'
      : node.type === 'Literal' ? 'a special literal' : 'an expression';
    throw new SaveError('expression', `"${name}" is not a plain value in the source (it is ${kind}); edit it by hand.`);
  }
}

function formatValue(value, oldRaw) {
  if (typeof value === 'string') {
    const quote = oldRaw && oldRaw[0] === '"' ? '"' : "'";
    const body = value
      .replace(/\\/g, '\\\\')
      .replace(new RegExp(quote, 'g'), '\\' + quote)
      .replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
      .replace(new RegExp(String.fromCharCode(0x2028), 'g'), '\\u2028').replace(new RegExp(String.fromCharCode(0x2029), 'g'), '\\u2029');
    return quote + body + quote;
  }
  if (typeof value === 'number') { return Object.is(value, -0) ? '0' : String(value); }
  return String(value); // true / false / null
}

function lineAt(text, index) {
  const start = text.lastIndexOf('\n', index - 1) + 1;
  let end = text.indexOf('\n', index);
  if (end === -1) { end = text.length; }
  return { start, end, text: text.slice(start, end).replace(/\r$/, '') };
}

// edit: { target: 'class', className, path: [...] } | { target: 'declaration', at: { line, column }, path: [...] }
function planEdit(text, edit, value) {
  if (!isPrimitive(value)) { throw new SaveError('value', 'Only strings, finite numbers, booleans and null can be saved.'); }
  if (!edit || !Array.isArray(edit.path) || !edit.path.length || edit.path.some(p => typeof p !== 'string' || !p)) {
    throw new SaveError('request', 'A property path is required.');
  }
  const ast = parse(text);
  let prop;
  if (edit.target === 'class') {
    prop = resolvePath(findDefine(ast, String(edit.className)), edit.path, true, 'class');
  } else if (edit.target === 'declaration') {
    if (!edit.at || !(edit.at.line > 0) || !(edit.at.column > 0)) { throw new SaveError('request', 'A declaration position is required.'); }
    prop = resolvePath(findDeclarationObject(ast, edit.at), edit.path, false, 'declaration');
  } else {
    throw new SaveError('request', `Unknown target "${edit.target}".`);
  }
  const node = prop.value;
  assertLiteral(node, edit.path.join('.'));
  const oldRaw = text.slice(node.start, node.end);
  const newRaw = formatValue(value, oldRaw);
  const line = lineAt(text, node.start);
  const multiLine = text.slice(node.start, node.end).includes('\n');
  const after = multiLine ? null : (text.slice(line.start, node.start) + newRaw + text.slice(node.end, line.end)).replace(/\r$/, '');
  return {
    start: node.start,
    end: node.end,
    oldRaw,
    newRaw,
    line: node.loc.start.line,
    column: node.loc.start.column + 1,
    before: line.text,
    after,
    unchanged: oldRaw === newRaw
  };
}

function applyEdit(text, plan) {
  return text.slice(0, plan.start) + plan.newRaw + text.slice(plan.end);
}

module.exports = { planEdit, applyEdit, formatValue, SaveError };
