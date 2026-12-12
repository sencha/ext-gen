'use strict';

const { serialize } = require('./serialize');
const { isAlive, idOf, safe } = require('./tree');

// Records events fired by components and stores, plus (classic) layout runs.
// Nothing is hooked until start(): each observable gets an instance-level
// wrapper around fireEventArgs (the method every fireEvent goes through), which
// stop() removes again. Entries are batched to the frontend.
function createEventRecorder({ Ext, emit, refFor, now, flushMs, maxPending, layoutHook }) {
  const clock = now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const wrapped = new Map(); // observable -> hadOwnFireEventArgs
  let recording = false;
  let pending = [];
  let timer = null;
  let seq = 0;
  let t0 = 0;
  let layoutRestore = null;

  function flush() {
    timer = null;
    if (!pending.length) { return; }
    const batch = pending;
    pending = [];
    emit('events.batch', { entries: batch });
  }

  function push(entry) {
    entry.seq = ++seq;
    entry.t = Math.round((clock() - t0) * 10) / 10;
    pending.push(entry);
    // Never let a runaway event storm grow memory without bound.
    if (pending.length > (maxPending || 2000)) { pending.splice(0, pending.length - (maxPending || 2000)); }
    if (timer === null) { timer = setTimeout(flush, flushMs == null ? 200 : flushMs); }
  }

  function sourceOf(o) {
    if (o.isStore) {
      return { kind: 'store', ref: refFor(o), id: safe(() => o.getStoreId(), o.storeId) || null, className: o.$className || null };
    }
    return { kind: 'component', id: idOf(o), xtype: o.xtype || null, className: o.$className || null };
  }

  function track(o) {
    if (!o || wrapped.has(o) || typeof o.fireEventArgs !== 'function') { return; }
    const hadOwn = Object.prototype.hasOwnProperty.call(o, 'fireEventArgs');
    const orig = o.fireEventArgs;
    wrapped.set(o, { hadOwn, orig });
    o.fireEventArgs = function (eventName, args) {
      if (recording) {
        try {
          // Arguments after the source (args[0]) are shallow-serialized to keep this cheap.
          push({
            source: sourceOf(this),
            event: String(eventName),
            // depth 2 = the args array plus one level inside each argument
            args: serialize(Array.prototype.slice.call(args || [], 1, 4), { depth: 2, maxKeys: 8, maxItems: 4, maxString: 120, refFor })
          });
        } catch (e) { /* never break the app */ }
      }
      return orig.apply(this, arguments);
    };
  }

  function untrack(o) {
    const w = wrapped.get(o);
    if (!w) { return; }
    if (w.hadOwn) { o.fireEventArgs = w.orig; } else { delete o.fireEventArgs; }
    wrapped.delete(o);
  }

  function hookLayouts() {
    if (!layoutHook) { return null; }
    return layoutHook.subscribe(info => {
      if (recording) { push({ source: { kind: 'layout' }, event: 'layout', duration: info.duration, args: [info.layouts] }); }
    });
  }

  function trackAll() {
    safe(() => Ext.ComponentManager.getAll(), []).forEach(c => { if (isAlive(c)) { track(c); } });
    safe(() => Ext.data.StoreManager.each(s => { track(s); }), null);
  }

  return {
    start() {
      if (recording) { return { recording: true }; }
      recording = true;
      t0 = clock();
      seq = 0;
      trackAll();
      layoutRestore = hookLayouts();
      return { recording: true, tracked: wrapped.size, layouts: !!layoutRestore };
    },
    stop() {
      recording = false;
      for (const o of Array.from(wrapped.keys())) { untrack(o); }
      if (layoutRestore) { layoutRestore(); layoutRestore = null; }
      if (timer !== null) { clearTimeout(timer); }
      flush();
      return { recording: false };
    },
    // Components created while recording, hooked synchronously at registration
    // so their very first events (initialize, activate...) are not missed.
    trackComponent(c) {
      if (recording && c) { track(c); }
    },
    state: () => ({ recording, tracked: wrapped.size }),
    dispose() { this.stop(); }
  };
}

module.exports = { createEventRecorder };
