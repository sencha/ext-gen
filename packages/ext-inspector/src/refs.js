'use strict';

// Stable string handles ("r12") for objects that have no reliable id of their
// own (stores, records, view models). Frontends address them by handle; the
// registry holds them weakly where WeakRef exists, so inspecting never keeps
// destroyed stores or records alive.
function createRefs() {
  const handles = new WeakMap(); // obj -> handle
  const targets = new Map();     // handle -> WeakRef | obj
  const hasWeakRef = typeof WeakRef === 'function';
  let seq = 0;

  function refFor(obj) {
    if (!obj || typeof obj !== 'object') { return undefined; }
    let h = handles.get(obj);
    if (!h) {
      h = 'r' + (++seq);
      handles.set(obj, h);
      targets.set(h, hasWeakRef ? new WeakRef(obj) : obj);
    }
    return h;
  }

  function get(handle) {
    const t = targets.get(handle);
    if (!t) { return null; }
    const obj = hasWeakRef ? t.deref() : t;
    if (!obj || obj.destroyed || obj.isDestroyed) {
      targets.delete(handle);
      return null;
    }
    return obj;
  }

  return { refFor, get, size: () => targets.size };
}

module.exports = { createRefs };
