'use strict';

const { isAlive, summarize } = require('./tree');
const { rectOf } = require('./details');

// Maps a DOM element to the innermost live Ext component that owns it. Both
// toolkits give a component's main element the component id, and tag inner
// elements with data-componentid, so walking up the DOM covers classic and modern.
function componentFromElement(Ext, el) {
  for (let node = el; node && node.nodeType === 1; node = node.parentNode) {
    const ids = [node.getAttribute && node.getAttribute('data-componentid'), node.id];
    for (const id of ids) {
      if (!id) { continue; }
      const c = Ext.getCmp(id);
      if (isAlive(c)) { return c; }
    }
  }
  return null;
}

// Component under a viewport point. `ignore` is a CSS selector for elements to
// look through (the inspector's own overlay).
function componentAt(Ext, doc, x, y, ignore) {
  if (!doc) { return null; }
  const stack = typeof doc.elementsFromPoint === 'function'
    ? doc.elementsFromPoint(x, y)
    : [doc.elementFromPoint && doc.elementFromPoint(x, y)];
  for (const el of stack) {
    if (!el) { continue; }
    if (ignore && typeof el.closest === 'function' && el.closest(ignore)) { continue; }
    const c = componentFromElement(Ext, el);
    if (c) { return { summary: summarize(c, 0), rect: rectOf(c) }; }
  }
  return null;
}

module.exports = { componentFromElement, componentAt };
