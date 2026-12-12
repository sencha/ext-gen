'use strict';

const { useEffect, useRef, useState } = require('preact/hooks');
const { html } = require('./html');

// Rows have a fixed height so the tree can be virtualized: only the rows in
// view (plus OVERSCAN above/below) are rendered, which keeps apps with
// thousands of components smooth.
const ROW_H = 20;
const OVERSCAN = 12;

function shortClass(name) {
  return name ? name.split('.').pop() : '?';
}

function TreeRow({ row, selected, onToggle, nav }) {
  const n = row.node;
  const cls = ['row', 'mono', selected ? 'sel' : '', row.isMatch ? 'match' : '', n.hidden ? 'dim' : ''].join(' ');
  return html`<div class=${cls} data-id=${n.id} style=${{ paddingLeft: 8 + row.depth * 14 + 'px', height: ROW_H + 'px' }}
      onClick=${() => nav.select(n.id)} onMouseEnter=${() => nav.hover(n.id)}>
    <span class="tw" onClick=${e => { e.stopPropagation(); if (row.hasChildren) { onToggle(n.id); } }}>
      ${row.hasChildren ? (row.isOpen ? '▾' : '▸') : ''}</span>
    <span class="xt">${n.xtype || shortClass(n.className)}</span>
    ${n.label && html`<span class="lbl">"${n.label}"</span>`}
    ${n.reference && html`<span class="tag">ref=${n.reference}</span>`}
    <span class="idt">#${n.id}</span>
    ${n.floating && html`<span class="tag">floating</span>`}
    ${n.hidden && html`<span class="tag">hidden</span>`}
  </div>`;
}

// Which slice of rows to render for a scroll position.
function visibleRange(count, scrollTop, viewHeight) {
  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN);
  const last = Math.min(count, Math.ceil((scrollTop + viewHeight) / ROW_H) + OVERSCAN);
  return { first, last };
}

function Tree({ rows, selectedId, onToggle, nav }) {
  const ref = useRef(null);
  const [view, setView] = useState({ top: 0, height: 400 });

  useEffect(() => {
    const el = ref.current;
    if (!el) { return undefined; }
    const update = () => setView({ top: el.scrollTop, height: el.clientHeight || 400 });
    update();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    if (ro) { ro.observe(el); }
    return () => { if (ro) { ro.disconnect(); } };
  }, []);

  // Keep the selected row in view (e.g. after picking on the page).
  useEffect(() => {
    const el = ref.current;
    if (!el || selectedId == null) { return; }
    const idx = rows.findIndex(r => r.node.id === selectedId);
    if (idx < 0) { return; }
    const top = idx * ROW_H;
    if (top < el.scrollTop) { el.scrollTop = top; } else if (top + ROW_H > el.scrollTop + el.clientHeight) { el.scrollTop = top + ROW_H - el.clientHeight; }
  }, [selectedId, rows]);

  const { first, last } = visibleRange(rows.length, view.top, view.height);
  return html`<div class="tree" ref=${ref} onMouseLeave=${() => nav.hover(null)}
      onScroll=${e => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}>
    <div style=${{ height: rows.length * ROW_H + 'px', position: 'relative' }}>
      <div style=${{ position: 'absolute', left: 0, right: 0, top: first * ROW_H + 'px' }}>
        ${rows.slice(first, last).map(row => html`<${TreeRow} key=${row.node.id} row=${row} selected=${row.node.id === selectedId} onToggle=${onToggle} nav=${nav} />`)}
      </div>
    </div>
    ${rows.length === 0 && html`<div class="empty">No components match.</div>`}
  </div>`;
}

module.exports = { Tree, visibleRange, ROW_H };
