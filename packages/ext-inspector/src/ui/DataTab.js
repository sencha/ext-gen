'use strict';

const { useState, useEffect, useCallback } = require('preact/hooks');
const { html } = require('./html');
const { Editable } = require('./Editable');
const { ValueView } = require('./ValueView');

const PAGE = 100;

// Stores reachable from the app, and a record grid for the selected one.
function DataTab({ api, active, storeRef, setStoreRef }) {
  const { client } = api;
  const [stores, setStores] = useState([]);
  const [showInternal, setShowInternal] = useState(false);
  const [page, setPage] = useState(null);
  const [error, setError] = useState(null);
  const [start, setStart] = useState(0);

  const loadStores = useCallback(() => client.request('stores.list').then(r => setStores(r.stores), e => setError(e.message)), [client]);
  const loadPage = useCallback(() => {
    if (!storeRef) { setPage(null); return; }
    client.request('store.records', { ref: storeRef, start, limit: PAGE }).then(p => { setPage(p); setError(null); },
      e => { setPage(null); setError(e.message); });
  }, [client, storeRef, start]);

  useEffect(() => { if (active) { loadStores(); } }, [active, loadStores]);
  useEffect(() => { setStart(0); }, [storeRef]);
  useEffect(() => { if (active) { loadPage(); } }, [active, loadPage]);

  const visible = stores.filter(s => showInternal || !s.internal);
  // usedBy is computed by stores.list (it scans components); the page summary does not repeat it.
  const listed = stores.find(s => s.ref === storeRef);
  const usedBy = listed ? listed.usedBy : [];
  const total = page ? page.summary.count : 0;

  return html`<div class="tab-body">
    <div class="bar2">
      <span class="status">${visible.length} stores</span>
      <button class=${showInternal ? 'on' : ''} onClick=${() => setShowInternal(!showInternal)}>internal</button>
      <button title="Refresh" onClick=${() => { loadStores(); loadPage(); }}>⟳</button>
    </div>
    <div class="split">
      <div class="list">
        ${visible.map(s => html`<div key=${s.ref} class=${'row mono' + (s.ref === storeRef ? ' sel' : '')} onClick=${() => setStoreRef(s.ref)}>
          <span class="xt">${s.storeId || '(no storeId)'}</span>
          <span class="idt">${s.model ? s.model.split('.').pop() : s.className}</span>
          <span class="tag">${s.count == null ? '?' : s.count}</span>
          ${s.loading && html`<span class="tag">loading</span>`}
        </div>`)}
        ${visible.length === 0 && html`<div class="empty">No stores found.</div>`}
      </div>
      <div class="details">
        ${error && html`<div class="empty">${error}</div>`}
        ${!page && !error && html`<div class="empty">Select a store to see its records.</div>`}
        ${page && html`<div>
          <div class="d-head">
            <div class="name mono">${page.summary.storeId || '(no storeId)'} <span class="idt">${page.summary.className}</span></div>
            <div class="tags">
              <span class="tag">${page.summary.count} records</span>
              ${page.summary.total != null && page.summary.total !== page.summary.count && html`<span class="tag">total ${page.summary.total}</span>`}
              ${page.summary.filters > 0 && html`<span class="tag">${page.summary.filters} filters</span>`}
              ${page.summary.sorters > 0 && html`<span class="tag">${page.summary.sorters} sorters</span>`}
              ${page.summary.remoteSort && html`<span class="tag">remoteSort</span>`}
              ${page.summary.remoteFilter && html`<span class="tag">remoteFilter</span>`}
              ${page.summary.model && html`<span class="tag">${page.summary.model}</span>`}
            </div>
            ${usedBy.length > 0 && html`<div class="crumbs mono">used by ${usedBy.map(id => html`
              <a onClick=${() => api.nav.select(id)} onMouseEnter=${() => api.nav.hover(id)} onMouseLeave=${() => api.nav.hover(null)}>#${id}</a>`)}</div>`}
          </div>
          <div class="plain hint-line">Double-click a cell to edit it (record.set). Modified fields are marked •.</div>
          <div class="grid-wrap"><table class="grid mono">
            <thead><tr><th>#</th>${page.fields.map(f => html`<th title=${f.type || ''}>${f.name}</th>`)}</tr></thead>
            <tbody>${page.records.map((r, i) => html`<tr key=${r.ref} class=${r.phantom ? 'phantom' : ''}>
              <td class="idt">${page.start + i}${r.dirty ? ' •' : ''}</td>
              ${page.fields.map(f => html`<td class=${r.modified.includes(f.name) ? 'mod' : ''}>
                <${Editable} value=${r.data[f.name]} nav=${api.nav}
                  onCommit=${v => client.request('record.set', { ref: r.ref, field: f.name, value: v }).then(loadPage)} /></td>`)}
            </tr>`)}</tbody>
          </table></div>
          ${total > PAGE && html`<div class="bar2">
            <button disabled=${start === 0} onClick=${() => setStart(Math.max(0, start - PAGE))}>‹ prev</button>
            <span class="status">${start + 1}–${Math.min(total, start + PAGE)} of ${total}</span>
            <button disabled=${start + PAGE >= total} onClick=${() => setStart(start + PAGE)}>next ›</button>
          </div>`}
          ${page.fields.length === 0 && page.records.length > 0 && html`<div>${page.records.map(r => html`<div class="kv mono"><${ValueView} value=${r.data} nav=${api.nav} /></div>`)}</div>`}
        </div>`}
      </div>
    </div>
  </div>`;
}

module.exports = { DataTab };
