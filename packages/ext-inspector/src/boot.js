'use strict';

const { createAgent } = require('./agent');
const { installHook, HOOK_NAME } = require('./protocol');

const STORAGE_KEY = 'ext-inspector';

function disabledAtRuntime(win) {
  // Per-browser opt-out without rebuilding: localStorage['ext-inspector'] = 'off'
  try { return win.localStorage && win.localStorage.getItem(STORAGE_KEY) === 'off'; } catch (e) { return false; }
}

function canMountUI(win) {
  const doc = win.document;
  return !!(doc && doc.body && typeof doc.body.attachShadow === 'function');
}

// Waits for Ext to load and the framework to be ready, then installs the agent,
// the global hook and (unless ui: false) the overlay. Safe to call more than once.
function boot(win, options) {
  const opts = Object.assign({ pollMs: 50, timeoutMs: 60000, log: true, ui: true }, options);
  if (!win || win[HOOK_NAME] || disabledAtRuntime(win)) { return; }
  const started = Date.now();

  (function waitForExt() {
    const Ext = win.Ext;
    if (!Ext || !Ext.ComponentManager || !Ext.onReady) {
      if (Date.now() - started < opts.timeoutMs) { setTimeout(waitForExt, opts.pollMs); }
      return;
    }
    Ext.onReady(() => {
      if (win[HOOK_NAME]) { return; }
      const agent = createAgent({ Ext, window: win });
      if (!agent.env.usable) {
        agent.dispose();
        if (opts.log) { console.warn('[ext-inspector] not started:', agent.env.warnings.join('; ')); }
        return;
      }
      const hook = installHook(win, agent, { env: agent.env });
      agent.emit('ready', agent.env);
      if (opts.ui && canMountUI(win)) {
        // Lazy so agent-only consumers (tests, the future extension bridge) skip Preact.
        require('./ui').mountOverlay(win, hook);
      }
      if (opts.log) {
        const e = agent.env;
        console.info(`[ext-inspector] attached to Ext JS ${e.version} (${e.toolkit}${e.profile ? ', ' + e.profile : ''}) — Ctrl+Shift+E to open` +
          (e.warnings.length ? ' — ' + e.warnings.join('; ') : ''));
      }
    });
  })();
}

module.exports = { boot, STORAGE_KEY };
