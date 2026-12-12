'use strict';

const { safe } = require('./tree');

// One shared wrapper around classic's Ext.layout.Context#run, installed while at
// least one consumer (event recorder, performance view) listens. Separate
// wrappers would undo each other when restored in a different order.
function createLayoutHook(Ext, now) {
  const clock = now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const listeners = new Set();
  let restore = null;

  function install() {
    const Ctx = safe(() => Ext.layout && Ext.layout.Context, null);
    if (!Ctx || !Ctx.prototype || typeof Ctx.prototype.run !== 'function') { return false; }
    const run = Ctx.prototype.run;
    Ctx.prototype.run = function () {
      const start = clock();
      try { return run.apply(this, arguments); } finally {
        const info = {
          duration: Math.round((clock() - start) * 10) / 10,
          layouts: safe(() => this.layoutCount || (this.layouts && Object.keys(this.layouts).length) || null, null)
        };
        listeners.forEach(fn => { try { fn(info); } catch (e) { /* isolate */ } });
      }
    };
    restore = () => { Ctx.prototype.run = run; };
    return true;
  }

  return {
    // Returns an unsubscribe function, or null when this toolkit has no layout runs (modern).
    subscribe(fn) {
      if (!restore && !install()) { return null; }
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
        if (!listeners.size && restore) { restore(); restore = null; }
      };
    },
    active: () => !!restore
  };
}

module.exports = { createLayoutHook };
