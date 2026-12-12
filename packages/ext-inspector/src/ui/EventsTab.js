'use strict';

const { useState, useEffect, useRef, useMemo } = require('preact/hooks');
const { html } = require('./html');
const { preview } = require('./model');

const KEEP = 1000;

// Event / layout recorder. Hooks are only installed while recording.
function EventsTab({ api }) {
  const { client } = api;
  const [recording, setRecording] = useState(false);
  const [entries, setEntries] = useState([]);
  const [filter, setFilter] = useState('');
  const [kinds, setKinds] = useState({ component: true, store: true, layout: true });
  const listRef = useRef(null);
  const stick = useRef(true);

  useEffect(() => client.on('events.batch', p => setEntries(prev => {
    const next = prev.concat(p.entries);
    return next.length > KEEP ? next.slice(next.length - KEEP) : next;
  })), [client]);
  useEffect(() => { client.request('events.state').then(s => setRecording(!!s.recording)); }, [client]);
  // Keep following the newest entries unless the user scrolled up.
  useEffect(() => { const el = listRef.current; if (el && stick.current) { el.scrollTop = el.scrollHeight; } }, [entries]);

  const toggle = () => client.request(recording ? 'events.stop' : 'events.start').then(s => setRecording(!!s.recording));
  const q = filter.trim().toLowerCase();
  const shown = useMemo(() => entries.filter(e => kinds[e.source.kind] &&
    (!q || [e.event, e.source.id, e.source.xtype, e.source.className].some(v => v && String(v).toLowerCase().includes(q)))), [entries, kinds, q]);

  const sourceLabel = s => (s.kind === 'component' ? `${s.xtype || s.className} #${s.id}` : s.kind === 'store' ? `store ${s.id || s.className}` : 'layout run');

  return html`<div class="tab-body">
    <div class="bar2">
      <button class=${recording ? 'on rec' : ''} onClick=${toggle}>${recording ? '■ Stop' : '● Record'}</button>
      <button onClick=${() => setEntries([])}>Clear</button>
      ${['component', 'store', 'layout'].map(k => html`<label class="chk"><input type="checkbox" checked=${kinds[k]}
        onChange=${() => setKinds(Object.assign({}, kinds, { [k]: !kinds[k] }))} />${k}s</label>`)}
    </div>
    <div class="search"><input type="search" placeholder="Filter by event, id, xtype…" value=${filter} onInput=${e => setFilter(e.currentTarget.value)} /></div>
    <div class="status">${shown.length} of ${entries.length} entries${recording ? ' · recording' : ''}</div>
    <div class="list events mono" ref=${listRef}
      onScroll=${e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 30; }}>
      ${shown.map(e => html`<div key=${e.seq} class="ev">
        <span class="idt t">${e.t.toFixed(1)}</span>
        ${e.source.kind === 'component'
          ? html`<a class="lnk" onClick=${() => api.nav.select(e.source.id)} onMouseEnter=${() => api.nav.hover(e.source.id)} onMouseLeave=${() => api.nav.hover(null)}>${sourceLabel(e.source)}</a>`
          : e.source.kind === 'store' && e.source.ref
            ? html`<a class="lnk" onClick=${() => api.nav.openStore(e.source.ref)}>${sourceLabel(e.source)}</a>`
            : html`<span>${sourceLabel(e.source)}</span>`}
        <span class="xt">${e.event}</span>
        ${e.duration != null && html`<span class="tag">${e.duration} ms</span>`}
        <span class="dimv args">${(e.args || []).map(a => preview(a, 40)).join(', ')}</span>
      </div>`)}
      ${entries.length === 0 && html`<div class="empty">${recording ? 'Waiting for events…' : 'Press ● Record, then use the app.'}</div>`}
    </div>
  </div>`;
}

module.exports = { EventsTab };
