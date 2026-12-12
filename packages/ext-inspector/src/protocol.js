'use strict';

// Wire protocol shared by every frontend (in-page overlay now, DevTools
// extension later). All messages are plain JSON:
//
//   request : { type: 'request',  id, command, payload }
//   response: { type: 'response', id, result }  |  { type: 'response', id, error: { message } }
//   event   : { type: 'event',    event, payload }
//
// The in-page connection JSON-clones every message so the in-page frontend is
// held to the same rules as a cross-process one.

const PROTOCOL_VERSION = 1;
const HOOK_NAME = '__EXT_INSPECTOR_HOOK__';

function clone(msg) {
  return JSON.parse(JSON.stringify(msg));
}

// Installs the global hook. `agent` must provide handle(request) -> response
// (or a promise of one) and subscribe(fn) -> unsubscribe.
function installHook(win, agent, meta) {
  const hook = {
    protocol: PROTOCOL_VERSION,
    meta: Object.assign({}, meta),
    connect(onMessage) {
      let open = true;
      const unsubscribe = agent.subscribe(evt => {
        if (open) { onMessage(clone(evt)); }
      });
      return {
        send(msg) {
          const req = clone(msg);
          // Async like postMessage would be, so frontends can't rely on sync replies.
          Promise.resolve().then(() => agent.handle(req)).then(res => {
            if (open) { onMessage(clone(res)); }
          });
        },
        disconnect() {
          open = false;
          unsubscribe();
        }
      };
    }
  };
  Object.defineProperty(win, HOOK_NAME, { value: hook, configurable: true, enumerable: false, writable: false });
  return hook;
}

// Promise-based client over any connect()-style hook.
function createClient(hook) {
  let seq = 0;
  const pending = new Map();
  const listeners = new Map();
  const conn = hook.connect(msg => {
    if (msg.type === 'response' && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) { reject(new Error(msg.error.message)); } else { resolve(msg.result); }
    } else if (msg.type === 'event') {
      (listeners.get(msg.event) || []).forEach(fn => fn(msg.payload));
    }
  });
  return {
    request(command, payload) {
      const id = ++seq;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        conn.send({ type: 'request', id, command, payload: payload || {} });
      });
    },
    on(event, fn) {
      if (!listeners.has(event)) { listeners.set(event, []); }
      listeners.get(event).push(fn);
      return () => listeners.set(event, listeners.get(event).filter(f => f !== fn));
    },
    disconnect() {
      conn.disconnect();
      pending.forEach(p => p.reject(new Error('disconnected')));
      pending.clear();
    }
  };
}

module.exports = { PROTOCOL_VERSION, HOOK_NAME, installHook, createClient, clone };
