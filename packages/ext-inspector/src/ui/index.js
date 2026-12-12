'use strict';

const { render } = require('preact');
const { html } = require('./html');
const { App } = require('./App');
const { CSS } = require('./styles');
const { createClient } = require('../protocol');

// Mounts the overlay in a Shadow DOM so app CSS can't style it and its CSS
// can't leak into the app. It talks to the agent only through the hook, the
// same way the DevTools extension panel will.
function mountOverlay(win, hook) {
  const doc = win.document;
  if (doc.querySelector('[data-ext-inspector]')) { return null; }
  const host = doc.createElement('div');
  host.setAttribute('data-ext-inspector', '');
  host.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;';
  doc.body.appendChild(host);

  const root = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = CSS;
  root.appendChild(style);
  const mount = doc.createElement('div');
  root.appendChild(mount);

  const client = createClient(hook);
  render(html`<${App} client=${client} win=${win} host=${host} mode="overlay" />`, mount);

  return {
    host,
    unmount() {
      render(null, mount);
      client.disconnect();
      host.remove();
    }
  };
}

// Full-document mode for a DevTools panel; `hook` is any connect()-style bridge.
function mountPanel(win, hook, mountEl) {
  const doc = win.document;
  const style = doc.createElement('style');
  style.textContent = CSS.replace(':host { all: initial; }', 'html, body { margin: 0; height: 100%; }');
  doc.head.appendChild(style);
  const client = createClient(hook);
  render(html`<${App} client=${client} win=${win} host=${null} mode="panel" />`, mountEl || doc.body);
  return { client };
}

module.exports = { mountOverlay, mountPanel };
