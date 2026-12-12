'use strict';

// Tracks component creation/destruction by wrapping ComponentManager.register
// and unregister (no polling). Changes are batched and delivered after `delay`
// ms of quiet so view transitions that create hundreds of components produce a
// single notification.
function watchRegistry(Ext, onChange, options) {
  const opts = Object.assign({ delay: 100 }, options);
  // Never call timers as methods of opts: browsers throw "Illegal invocation"
  // when window.setTimeout runs with a foreign `this`.
  const setTimer = opts.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimeout || (t => clearTimeout(t));
  const CM = Ext.ComponentManager;
  const originals = {};
  let added = new Set();
  let removed = new Set();
  let timer = null;

  function idOf(c) {
    try { return c && (typeof c.getId === 'function' ? c.getId() : c.id); } catch (e) { return null; }
  }

  function flush() {
    timer = null;
    const payload = { added: Array.from(added), removed: Array.from(removed) };
    added = new Set();
    removed = new Set();
    if (payload.added.length || payload.removed.length) { onChange(payload); }
  }

  function schedule() {
    if (timer !== null) { clearTimer(timer); }
    timer = setTimer(flush, opts.delay);
  }

  function wrap(method, record) {
    const orig = CM[method];
    if (typeof orig !== 'function') { return; }
    originals[method] = orig;
    CM[method] = function (cmp) {
      const result = orig.apply(this, arguments);
      try {
        const id = idOf(cmp);
        if (id != null) { record(id, cmp); schedule(); }
      } catch (e) { /* never break the app */ }
      return result;
    };
  }

  wrap('register', (id, cmp) => {
    removed.delete(id);
    added.add(id);
    // Synchronous hook for consumers that must not miss a new component's first
    // events (the event recorder); the batched notification comes later.
    if (opts.onRegister) { opts.onRegister(cmp); }
  });
  wrap('unregister', id => { if (!added.delete(id)) { removed.add(id); } });

  return function dispose() {
    Object.keys(originals).forEach(m => { CM[m] = originals[m]; });
    if (timer !== null) { clearTimer(timer); timer = null; }
  };
}

module.exports = { watchRegistry };
