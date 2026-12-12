'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createFakeExt } = require('./fake-ext');
const { componentFromElement, componentAt } = require('../src/locate');

function el(attrs, parent) {
  return {
    nodeType: 1,
    id: attrs.id || '',
    parentNode: parent || null,
    getAttribute: name => (attrs[name] == null ? null : attrs[name]),
    closest(sel) {
      for (let n = this; n; n = n.parentNode) { if (sel === '[data-ext-inspector]' && n.inspector) { return n; } }
      return null;
    }
  };
}

test('maps inner elements to the owning component via id or data-componentid', () => {
  const { Ext, create } = createFakeExt();
  create({ id: 'panel-1' });
  create({ id: 'button-2' });
  const panelEl = el({ id: 'panel-1' });
  const body = el({ id: 'ext-element-9' }, panelEl);         // anonymous inner element
  const btnInner = el({ 'data-componentid': 'button-2' }, body);
  assert.equal(componentFromElement(Ext, body).getId(), 'panel-1');
  assert.equal(componentFromElement(Ext, btnInner).getId(), 'button-2');
  assert.equal(componentFromElement(Ext, el({ id: 'nothing' })), null);
});

test('destroyed components are skipped in favour of a live ancestor', () => {
  const { Ext, create } = createFakeExt();
  create({ id: 'outer' });
  const inner = create({ id: 'inner' });
  inner.destroyed = true;
  const outerEl = el({ id: 'outer' });
  assert.equal(componentFromElement(Ext, el({ id: 'inner' }, outerEl)).getId(), 'outer');
});

test('componentAt looks through the inspector overlay', () => {
  const { Ext, create } = createFakeExt();
  create({ id: 'grid-1', xtype: 'grid' });
  const overlay = el({});
  overlay.inspector = true;
  const overlayChild = el({}, overlay);
  const gridEl = el({ id: 'grid-1' });
  const doc = { elementsFromPoint: () => [overlayChild, gridEl] };
  const hit = componentAt(Ext, doc, 10, 10, '[data-ext-inspector]');
  assert.equal(hit.summary.id, 'grid-1');
  assert.equal(hit.summary.xtype, 'grid');
  assert.equal(componentAt(Ext, { elementsFromPoint: () => [] }, 0, 0), null);
  assert.equal(componentAt(Ext, null, 0, 0), null);
});
