'use strict';

// DevTools extension transport. The panel talks to the page only through
// chrome.devtools.inspectedWindow.eval, so the extension needs no content
// scripts, no background worker and no host permissions:
//
//   panel --eval(send)--> page bridge --hook.connect--> agent
//   panel <--eval(drain) polling-- page bridge queue <-- agent messages
//
// BRIDGE_SOURCE is evaluated in the page. It waits for the agent's hook (the
// page may still be loading), forwards requests, and queues every message the
// agent sends until the panel drains it.

const BRIDGE_SOURCE = `(function () {
  if (window.__EXT_INSPECTOR_BRIDGE__) { return 'exists'; }
  var queue = [];
  var conn = null;
  function attach() {
    var hook = window.__EXT_INSPECTOR_HOOK__;
    if (!hook || typeof hook.connect !== 'function') { return false; }
    conn = hook.connect(function (m) {
      queue.push(m);
      if (queue.length > 5000) { queue.splice(0, queue.length - 5000); }
    });
    queue.push({ type: 'bridge', event: 'attached', protocol: hook.protocol });
    return true;
  }
  if (!attach()) {
    var tries = 0;
    var timer = setInterval(function () { if (attach() || ++tries > 240) { clearInterval(timer); } }, 250);
  }
  window.__EXT_INSPECTOR_BRIDGE__ = {
    send: function (m) {
      if (conn) { conn.send(m); return; }
      queue.push({ type: 'response', id: m.id, error: { message: 'Ext Inspector agent not found on this page. ' +
        'It is only present in development builds started with --env inspector=yes (npm start in an ext-gen app).' } });
    },
    drain: function () { var out = queue; queue = []; return JSON.stringify(out); }
  };
  return 'installed';
})()`;

// A connect()-style hook backed by eval + polling. `evalInPage(expr)` must
// return a promise of the expression's value (wraps inspectedWindow.eval).
function createRemoteHook({ evalInPage, pollMs, onAttached }) {
  const listeners = new Set();
  let timer = null;
  let stopped = false;

  function deliver(list) {
    list.forEach(m => {
      if (m.type === 'bridge') { if (m.event === 'attached' && onAttached) { onAttached(m); } return; }
      listeners.forEach(fn => { try { fn(m); } catch (e) { /* isolate */ } });
    });
  }

  function poll() {
    if (stopped) { return; }
    evalInPage('window.__EXT_INSPECTOR_BRIDGE__ ? window.__EXT_INSPECTOR_BRIDGE__.drain() : "[]"')
      .then(raw => deliver(JSON.parse(raw || '[]')), () => {})
      .then(() => { if (!stopped) { timer = setTimeout(poll, pollMs == null ? 120 : pollMs); } });
  }

  const ready = evalInPage(BRIDGE_SOURCE).then(() => { poll(); });

  return {
    protocol: 1,
    ready,
    connect(onMessage) {
      listeners.add(onMessage);
      return {
        send(msg) {
          ready.then(() => evalInPage(`window.__EXT_INSPECTOR_BRIDGE__.send(${JSON.stringify(msg)})`))
            .catch(e => onMessage({ type: 'response', id: msg.id, error: { message: String(e && e.message || e) } }));
        },
        disconnect() { listeners.delete(onMessage); }
      };
    },
    stop() { stopped = true; clearTimeout(timer); }
  };
}

module.exports = { BRIDGE_SOURCE, createRemoteHook };
