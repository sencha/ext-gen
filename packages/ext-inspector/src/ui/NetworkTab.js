'use strict';

const { useState, useEffect, useMemo } = require('preact/hooks');
const { html } = require('./html');
const { ValueView } = require('./ValueView');

const KEEP = 500;

function shortUrl(u) {
  return String(u).replace(/[?&]_dc=\d+/, '').replace(/\?$/, '');
}

function prettyBody(text) {
  if (text == null) { return null; }
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch (e) { return text; }
}

// Ext.Ajax / proxy traffic, attributed to the store that issued it.
function NetworkTab({ api }) {
  const { client } = api;
  const [recording, setRecording] = useState(false);
  const [available, setAvailable] = useState(true);
  const [entries, setEntries] = useState([]);
  const [filter, setFilter] = useState('');
  const [onlyFailed, setOnlyFailed] = useState(false);
  const [selected, setSelected] = useState(null);

  useEffect(() => client.on('network.batch', p => setEntries(prev => {
    const next = prev.concat(p.entries);
    return next.length > KEEP ? next.slice(next.length - KEEP) : next;
  })), [client]);
  useEffect(() => { client.request('network.state').then(s => { setRecording(!!s.recording); setAvailable(s.available !== false); }); }, [client]);

  const toggle = () => client.request(recording ? 'network.stop' : 'network.start')
    .then(s => { setRecording(!!s.recording); setAvailable(s.available !== false); });
  const q = filter.trim().toLowerCase();
  const shown = useMemo(() => entries.filter(e => (!onlyFailed || !e.ok) &&
    (!q || [e.url, e.method, e.store && e.store.storeId, e.store && e.store.className, String(e.status)].some(v => v && String(v).toLowerCase().includes(q)))),
  [entries, q, onlyFailed]);
  const sel = selected != null ? entries.find(e => e.seq === selected) : null;

  return html`<div class="tab-body">
    <div class="bar2">
      <button class=${recording ? 'on rec' : ''} onClick=${toggle} disabled=${!available}>${recording ? '■ Stop' : '● Record'}</button>
      <button onClick=${() => { setEntries([]); setSelected(null); }}>Clear</button>
      <label class="chk"><input type="checkbox" checked=${onlyFailed} onChange=${() => setOnlyFailed(!onlyFailed)} />failed only</label>
    </div>
    ${!available && html`<div class="warn">Ext.Ajax is not available in this app.</div>`}
    <div class="search"><input type="search" placeholder="Filter by URL, store, method, status…" value=${filter} onInput=${e => setFilter(e.currentTarget.value)} /></div>
    <div class="status">${shown.length} of ${entries.length} requests${recording ? ' · recording' : ''}</div>
    <div class="split">
      <div class="list mono">
        ${shown.map(e => html`<div key=${e.seq} class=${'ev net' + (e.seq === selected ? ' sel' : '') + (e.ok ? '' : ' fail')} onClick=${() => setSelected(e.seq)}>
          <span class="tag">${e.method}</span>
          <span class=${e.ok ? 'n' : 'err-text'}>${e.status == null ? '—' : e.status}</span>
          <span class="url" title=${e.url}>${shortUrl(e.url)}</span>
          ${e.store && html`<a class="lnk" title="Show store" onClick=${ev => { ev.stopPropagation(); api.nav.openStore(e.store.ref); }}>${e.store.storeId || e.store.className.split('.').pop()}</a>`}
          <span class="idt">${e.duration == null ? '' : e.duration + ' ms'}</span>
        </div>`)}
        ${entries.length === 0 && html`<div class="empty">${recording ? 'Waiting for requests… (load a store or call Ext.Ajax)' : 'Press ● Record, then use the app.'}</div>`}
      </div>
      <div class="details">
        ${!sel && html`<div class="empty">Select a request to see its parameters and response.</div>`}
        ${sel && html`<div>
          <div class="d-head">
            <div class="name mono">${sel.method} ${shortUrl(sel.url)}</div>
            <div class="tags">
              <span class="tag">${sel.status == null ? 'no status' : sel.status}${sel.statusText ? ' ' + sel.statusText : ''}</span>
              ${sel.duration != null && html`<span class="tag">${sel.duration} ms</span>`}
              ${sel.size != null && html`<span class="tag">${sel.size} chars</span>`}
              ${sel.action && html`<span class="tag">action: ${sel.action}</span>`}
              ${sel.store && html`<a class="lnk" onClick=${() => api.nav.openStore(sel.store.ref)}>store ${sel.store.storeId || sel.store.className}</a>`}
            </div>
          </div>
          <details class="sec" open><summary>Params</summary>
            <div class="kv mono"><${ValueView} value=${sel.params} nav=${api.nav} startOpen=${true} /></div></details>
          ${sel.requestBody != null && html`<details class="sec" open><summary>Request body</summary><pre class="body mono">${prettyBody(sel.requestBody)}</pre></details>`}
          <details class="sec" open><summary>Response</summary>
            ${sel.responseBody == null ? html`<div class="plain">(no body)</div>` : html`<pre class="body mono">${prettyBody(sel.responseBody)}</pre>`}</details>
        </div>`}
      </div>
    </div>
  </div>`;
}

module.exports = { NetworkTab };
