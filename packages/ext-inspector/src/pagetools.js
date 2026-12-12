'use strict';

const { componentAt } = require('./locate');
const { rectOf } = require('./details');

// Page-side visuals owned by the agent: the highlight box and the click-to-pick
// mode. They live in the page (not in a frontend) so both the in-page overlay
// and a DevTools panel in another process can drive them over the protocol.
const IGNORE = '[data-ext-inspector], [data-ext-inspector-page]';

const CSS = `
:host { all: initial; }
.hl { position: fixed; pointer-events: none; border: 1.5px solid #0969da; background: rgba(9,105,218,.15); z-index: 1; display: none; }
.cap { position: absolute; left: -1.5px; bottom: 100%; margin-bottom: 2px; background: #0969da; color: #fff;
  padding: 1px 6px; border-radius: 3px; white-space: nowrap; font: 11px/1.4 ui-monospace, Menlo, monospace; }
.hl.below .cap { bottom: auto; top: 100%; margin: 2px 0 0; }
.hint { position: fixed; left: 50%; top: 10px; transform: translateX(-50%); background: #1f2328; color: #fff; display: none;
  padding: 5px 12px; border-radius: 999px; box-shadow: 0 4px 14px rgba(0,0,0,.25); font: 12px/1.45 system-ui, sans-serif; }
`;

function createPageTools({ Ext, win, getCmp, emit }) {
  const doc = win && win.document;
  if (!doc || !doc.body || typeof doc.body.attachShadow !== 'function') {
    // Non-DOM environments (unit tests): commands become no-ops.
    return { highlight() {}, pickStart() {}, pickStop() {}, dispose() {}, available: false };
  }

  let host = null;
  let box = null;
  let cap = null;
  let hint = null;
  let highlighted = null; // component id
  let picking = null;     // cleanup function

  function ensureHost() {
    if (host && host.isConnected) { return; }
    host = doc.createElement('div');
    host.setAttribute('data-ext-inspector-page', '');
    host.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483646;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style><div class="hl"><div class="cap"></div></div><div class="hint">Click a component to inspect it · Esc to cancel</div>`;
    box = root.querySelector('.hl');
    cap = root.querySelector('.cap');
    hint = root.querySelector('.hint');
    doc.body.appendChild(host);
  }

  function labelFor(summary, rect) {
    return `${summary.xtype || summary.className} #${summary.id} · ${Math.round(rect.width)}×${Math.round(rect.height)}`;
  }

  function draw(rect, label) {
    ensureHost();
    if (!rect || !rect.visible) { box.style.display = 'none'; return; }
    box.style.cssText = `display:block;left:${rect.x}px;top:${rect.y}px;width:${rect.width}px;height:${rect.height}px`;
    box.className = 'hl' + (rect.y < 22 ? ' below' : '');
    cap.textContent = label || '';
  }

  function redraw() {
    if (highlighted == null) { return; }
    const c = getCmp(highlighted);
    if (!c) { highlight(null); return; }
    const r = rectOf(c);
    draw(r, r ? labelFor({ xtype: c.xtype, className: c.$className, id: highlighted }, r) : '');
  }

  // Keep the box glued to the component while the page scrolls or resizes.
  const onViewportChange = () => redraw();

  function highlight(id) {
    if (id == null) {
      highlighted = null;
      if (box) { box.style.display = 'none'; }
      win.removeEventListener('scroll', onViewportChange, true);
      win.removeEventListener('resize', onViewportChange);
      return;
    }
    if (highlighted == null) {
      win.addEventListener('scroll', onViewportChange, true);
      win.addEventListener('resize', onViewportChange);
    }
    highlighted = id;
    redraw();
  }

  function pickStop(reason) {
    if (!picking) { return; }
    picking();
    picking = null;
    if (hint) { hint.style.display = 'none'; }
    if (box) { box.style.display = 'none'; }
    if (reason) { emit('pick.cancel', { reason }); }
  }

  function pickStart() {
    if (picking) { return; }
    highlight(null);
    ensureHost();
    hint.style.display = 'block';
    let frame = 0;
    let last = null;
    const raf = win.requestAnimationFrame ? win.requestAnimationFrame.bind(win) : fn => setTimeout(fn, 16);
    const caf = win.cancelAnimationFrame ? win.cancelAnimationFrame.bind(win) : clearTimeout;
    const isOwn = e => typeof e.composedPath === 'function' &&
      e.composedPath().some(n => n && n.hasAttribute && (n.hasAttribute('data-ext-inspector') || n.hasAttribute('data-ext-inspector-page')));
    const hit = e => componentAt(Ext, doc, e.clientX, e.clientY, IGNORE);

    const onMove = e => {
      if (isOwn(e)) { return; }
      caf(frame);
      frame = raf(() => {
        last = hit(e);
        if (last) { draw(last.rect, labelFor(last.summary, last.rect)); } else { box.style.display = 'none'; }
      });
    };
    // Swallow the whole press so the app never sees the picking click.
    const swallow = e => {
      if (isOwn(e)) { return; }
      e.preventDefault();
      e.stopPropagation();
      if (e.stopImmediatePropagation) { e.stopImmediatePropagation(); }
    };
    const onPick = e => {
      if (isOwn(e)) { return; }
      swallow(e);
      const target = hit(e) || last;
      pickStop();
      // The matching up/click events arrive after picking ends; keep swallowing briefly.
      const later = ['pointerup', 'mouseup', 'click', 'touchend'];
      later.forEach(t => doc.addEventListener(t, swallow, true));
      setTimeout(() => later.forEach(t => doc.removeEventListener(t, swallow, true)), 400);
      if (target) { emit('pick.done', { id: target.summary.id }); } else { emit('pick.cancel', { reason: 'nothing' }); }
    };
    const onKey = e => { if (e.key === 'Escape') { swallow(e); pickStop('escape'); } };

    const swallowed = ['mousedown', 'touchstart', 'pointerup', 'mouseup', 'click', 'dblclick', 'contextmenu'];
    doc.addEventListener('mousemove', onMove, true);
    doc.addEventListener('pointerdown', onPick, true);
    doc.addEventListener('keydown', onKey, true);
    swallowed.forEach(t => doc.addEventListener(t, swallow, true));
    picking = () => {
      caf(frame);
      doc.removeEventListener('mousemove', onMove, true);
      doc.removeEventListener('pointerdown', onPick, true);
      doc.removeEventListener('keydown', onKey, true);
      swallowed.forEach(t => doc.removeEventListener(t, swallow, true));
    };
  }

  return {
    available: true,
    highlight,
    pickStart,
    pickStop: () => pickStop('stopped'),
    dispose() {
      pickStop();
      highlight(null);
      if (host) { host.remove(); }
    }
  };
}

module.exports = { createPageTools, IGNORE };
