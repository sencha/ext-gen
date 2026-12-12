'use strict';

const { useState, useEffect, useMemo, useCallback, useRef } = require('preact/hooks');
const { html } = require('./html');
const { Tree } = require('./Tree');
const { Details } = require('./Details');
const { indexTree, defaultExpanded, textMatcher, flattenTree, ancestorsOf } = require('./model');

// Tree + search + details. `selection` lives in the shell so other tabs (and the
// picker) can select components too.
function ComponentsTab({ api, tree, selectedId, showInternal, active }) {
  const { client } = api;
  const [expanded, setExpanded] = useState(null);
  const [details, setDetails] = useState(null);
  const [detailsError, setDetailsError] = useState(null);
  const [vmInfo, setVmInfo] = useState(null);
  const [origin, setOrigin] = useState(null);
  const [capturing, setCapturing] = useState(false);
  const [filter, setFilter] = useState('');
  const [mode, setMode] = useState('text');
  const [query, setQuery] = useState(null);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;

  const index = useMemo(() => indexTree(tree.roots), [tree]);
  useEffect(() => { if (!expanded && tree.roots.length) { setExpanded(defaultExpanded(tree.roots, 3)); } }, [tree, expanded]);

  const load = useCallback(() => {
    const id = selectedRef.current;
    if (id == null) { setDetails(null); setDetailsError(null); setVmInfo(null); setOrigin(null); return; }
    client.request('component.get', { id }).then(
      d => { if (selectedRef.current === id) { setDetails(d); setDetailsError(null); } },
      e => { if (selectedRef.current === id) { setDetails(null); setVmInfo(null); setDetailsError(`#${id} was destroyed (${e.message}).`); } }
    );
    client.request('viewmodel.get', { id }).then(v => { if (selectedRef.current === id) { setVmInfo(v); } }, () => setVmInfo(null));
    client.request('component.origin', { id }).then(o => { if (selectedRef.current === id) { setOrigin(o); } }, () => setOrigin(null));
  }, [client]);

  useEffect(() => { load(); }, [selectedId, load]);
  useEffect(() => { client.request('origin.state').then(s => setCapturing(!!s.capturing)); }, [client]);
  const toggleCapture = () => client.request('origin.capture', { on: !capturing }).then(s => setCapturing(!!s.capturing));
  useEffect(() => client.on('tree.changed', () => { if (active) { load(); } }), [client, active, load]);

  // Make the selection visible whenever it (or the tree) changes.
  useEffect(() => {
    if (selectedId == null || !index.has(selectedId)) { return; }
    setExpanded(prev => {
      const missing = ancestorsOf(index, selectedId).filter(a => !(prev || new Set()).has(a));
      if (!missing.length) { return prev; }
      const next = new Set(prev || []);
      missing.forEach(a => next.add(a));
      return next;
    });
  }, [index, selectedId]);

  useEffect(() => {
    if (mode !== 'query' || !filter.trim()) { setQuery(null); return undefined; }
    const t = setTimeout(() => {
      client.request('query', { selector: filter }).then(r => setQuery({ ids: new Set(r.ids), error: r.error || null }));
    }, 200);
    return () => clearTimeout(t);
  }, [client, mode, filter, tree]);

  const match = useMemo(() => {
    if (mode === 'query') { return query && !query.error ? (n => query.ids.has(n.id)) : null; }
    return textMatcher(filter);
  }, [mode, query, filter]);

  const rows = useMemo(() => flattenTree(tree.roots, { expanded: expanded || new Set(), match, showInternal }),
    [tree, expanded, match, showInternal]);
  const matchCount = match ? rows.filter(r => r.isMatch).length : null;

  const toggle = useCallback(id => setExpanded(prev => {
    const next = new Set(prev || []);
    if (next.has(id)) { next.delete(id); } else { next.add(id); }
    return next;
  }), []);

  return html`<div class="tab-body">
    <div class="search">
      <input type="search" placeholder=${mode === 'query' ? 'ComponentQuery, e.g. button[text=Save]' : 'Filter by xtype, label, id, reference…'}
        value=${filter} onInput=${ev => setFilter(ev.currentTarget.value)} spellcheck=${false} />
      <button class=${mode === 'query' ? 'on' : ''} title="Toggle ComponentQuery mode" onClick=${() => setMode(mode === 'query' ? 'text' : 'query')}>CQ</button>
    </div>
    ${mode === 'query' && query && query.error && html`<div class="search err">${query.error}</div>`}
    <div class="status">${tree.total} components${matchCount != null ? ` · ${matchCount} match${matchCount === 1 ? '' : 'es'}` : ''}</div>
    <div class="split">
      <${Tree} rows=${rows} selectedId=${selectedId} onToggle=${toggle} nav=${api.nav} />
      <div class="details"><${Details} details=${details} error=${detailsError} index=${index} api=${api} vmInfo=${vmInfo} origin=${origin} capturing=${capturing} onToggleCapture=${toggleCapture} onChanged=${load} /></div>
    </div>
  </div>`;
}

module.exports = { ComponentsTab };
