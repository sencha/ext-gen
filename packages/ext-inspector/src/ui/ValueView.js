'use strict';

const { useState } = require('preact/hooks');
const { html } = require('./html');
const { preview, isExpandable } = require('./model');

// Renders a value produced by src/serialize.js. Component references are links
// that select that component; hovering them highlights it on the page.
function ValueView({ value, nav, startOpen }) {
  const [open, setOpen] = useState(!!startOpen);
  const v = value;

  if (v === null) { return html`<span class="val"><span class="kw">null</span></span>`; }
  if (typeof v === 'string') { return html`<span class="val"><span class="s">${JSON.stringify(v)}</span></span>`; }
  if (typeof v === 'number') { return html`<span class="val"><span class="n">${v}</span></span>`; }
  if (typeof v === 'boolean') { return html`<span class="val"><span class="kw">${String(v)}</span></span>`; }

  if (v.$t) {
    if (v.$t === 'component' && v.id != null) {
      return html`<span class="val"><span class="ref" title="Select ${v.id}"
        onClick=${() => nav.select(v.id)} onMouseEnter=${() => nav.hover(v.id)} onMouseLeave=${() => nav.hover(null)}>${preview(v)}</span></span>`;
    }
    if (v.$t === 'store' && v.ref && nav.openStore) {
      return html`<span class="val"><span class="ref" title="Show in Data tab" onClick=${() => nav.openStore(v.ref)}>${preview(v)}</span></span>`;
    }
    const cls = v.$t === 'string' ? 's' : (v.$t === 'number' || v.$t === 'bigint') ? 'n' : v.$t === 'undefined' ? 'kw' : 'dimv';
    return html`<span class="val"><span class=${cls}>${preview(v, 120)}</span></span>`;
  }

  if (!isExpandable(v)) {
    return html`<span class="val"><span class="dimv">${Array.isArray(v) ? '[]' : '{}'}</span></span>`;
  }

  const entries = Array.isArray(v)
    ? v.map((item, i) => (item && item.$t === 'truncated' ? ['…', { $t: 'more', kind: 'array', size: item.remaining }] : [String(i), item]))
    : Object.keys(v).filter(k => k !== '$className' && k !== '$truncated').map(k => [k, v[k]]);
  if (!Array.isArray(v) && v.$truncated) { entries.push(['…', `${v.$truncated} more keys`]); }

  return html`<span class="val">
    <span class="tg" onClick=${() => setOpen(!open)}>${open ? '▾' : '▸'} </span><span class="dimv" onClick=${() => setOpen(!open)}>${preview(v, open ? 30 : 80)}</span>
    ${open && html`<div class="kids">${entries.map(([k, child]) => html`
      <div key=${k}><span class="k" style="color:var(--kw)">${k}</span>: <${ValueView} value=${child} nav=${nav} /></div>`)}
    </div>`}
  </span>`;
}

module.exports = { ValueView };
