'use strict';

const { useState, useEffect, useCallback } = require('preact/hooks');
const { html } = require('./html');

function short(name) { return name ? name.split('.').pop() : ''; }

// Application, routes (which one matches the current token, its handlers) and controllers.
function AppTab({ api, active }) {
  const { client } = api;
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [token, setToken] = useState('');

  const load = useCallback(() => client.request('app.get').then(i => { setInfo(i); setError(null); }, e => setError(e.message)), [client]);
  useEffect(() => { if (active) { load(); } }, [active, load]);
  // Routes change the tree (views come and go): refresh while visible.
  useEffect(() => client.on('tree.changed', () => { if (active) { load(); } }), [client, active, load]);

  if (error) { return html`<div class="tab-body"><div class="empty">${error}</div></div>`; }
  if (!info) { return html`<div class="tab-body"><div class="empty">Loading…</div></div>`; }
  const a = info.application;
  const r = info.routing;
  const go = t => client.request('route.go', { token: t }).then(() => setTimeout(load, 300), e => api.notify(e.message, 'warn'));

  return html`<div class="tab-body"><div class="details" style="border-top:0">
    <details class="sec" open><summary>Application</summary>
      ${!a && html`<div class="plain">No Ext.app.Application found.</div>`}
      ${a && html`<div>
        <div class="kv mono"><span class="k">name</span><span class="val">${a.name}</span></div>
        <div class="kv mono"><span class="k">class</span><span class="val">${a.className}</span></div>
        ${a.mainView && html`<div class="kv mono"><span class="k">mainView</span><a class="lnk" onClick=${() => api.nav.select(a.mainView.id)}>${a.mainView.xtype} #${a.mainView.id}</a></div>`}
        ${a.defaultToken && html`<div class="kv mono"><span class="k">defaultToken</span><span class="val s">#${a.defaultToken}</span></div>`}
      </div>`}
    </details>

    <details class="sec" open><summary>Routes <span class="count">(${r.routes.length})</span></summary>
      <div class="kv mono"><span class="k">current</span><span class="val s">${r.token == null ? '(none)' : '#' + r.token}</span></div>
      <div class="search">
        <input class="mono" placeholder="Go to a route, e.g. personnelview" value=${token} onInput=${e => setToken(e.currentTarget.value)}
          onKeyDown=${e => { if (e.key === 'Enter' && token.trim()) { go(token.trim()); } }} />
        <button disabled=${!token.trim()} onClick=${() => go(token.trim())}>Go</button>
      </div>
      ${r.routes.map(rt => html`<div class=${'route' + (rt.matches ? ' match' : '')} key=${rt.url}>
        <div class="kv mono"><span class="k">${rt.url}</span>${rt.matches && html`<span class="tag">matches current</span>`}
          ${Object.keys(rt.conditions).length > 0 && html`<span class="idt">conditions: ${Object.keys(rt.conditions).join(', ')}</span>`}</div>
        ${rt.handlers.map((h, i) => html`<div class="kv mono sub" key=${i}>
          <span class="idt">→</span>
          ${h.controller && html`<a class="lnk" title="Open the handler in your editor"
            onClick=${() => api.openSource({ className: h.controller.className, member: h.action })}>${short(h.controller.className)}.${h.action || '?'}</a>`}
          ${!h.controller && html`<span class="val">${h.action || '?'}</span>`}
          ${h.before && html`<span class="tag" title="before handler">before: ${h.before}</span>`}
          ${h.lazy && html`<span class="tag">lazy</span>`}
          ${h.controller && h.controller.view && html`<a class="lnk idt" onClick=${() => api.nav.select(h.controller.view.id)}>on ${h.controller.view.xtype}</a>`}
        </div>`)}
      </div>`)}
      ${!r.available && html`<div class="plain">Ext.route.Router is not available.</div>`}
    </details>

    <details class="sec" open><summary>Controllers <span class="count">(${info.controllers.length})</span></summary>
      ${info.controllers.map(c => html`<div class="kv mono" key=${c.className + (c.view ? c.view.id : '')}>
        <a class="lnk" title="Open in editor" onClick=${() => api.openSource({ className: c.className })}>${short(c.className)}</a>
        <span class="tag">${c.kind}</span>
        ${c.view && html`<a class="lnk idt" onClick=${() => api.nav.select(c.view.id)}>on ${c.view.xtype} #${c.view.id}</a>`}
        ${c.routes.length > 0 && html`<span class="idt">routes: ${c.routes.join(', ')}</span>`}
        ${c.listen.length > 0 && html`<span class="idt">listens: ${c.listen.join(', ')}</span>`}
      </div>`)}
    </details>
  </div></div>`;
}

module.exports = { AppTab };
