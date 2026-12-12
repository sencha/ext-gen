'use strict';

const { useState, useEffect } = require('preact/hooks');
const { html } = require('./html');

// Component count over time as a small inline SVG line.
function Sparkline({ samples }) {
  if (!samples || samples.length < 2) { return null; }
  const w = 400;
  const h = 60;
  const max = Math.max(...samples.map(s => s.total));
  const min = Math.min(...samples.map(s => s.total));
  const span = Math.max(1, max - min);
  const pts = samples.map((s, i) => `${(i / (samples.length - 1) * w).toFixed(1)},${(h - 4 - (s.total - min) / span * (h - 8)).toFixed(1)}`).join(' ');
  return html`<svg class="spark" viewBox=${`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img"
      aria-label=${`Component count from ${samples[0].total} to ${samples[samples.length - 1].total}`}>
    <polyline points=${pts} fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" />
  </svg>
  <div class="spark-axis mono"><span>${min}</span><span>components (max ${max})</span><span>${samples[samples.length - 1].t}s</span></div>`;
}

// Leak hunting (components that keep growing) and, in classic, layout timings.
function PerfTab({ api, active }) {
  const { client } = api;
  const [state, setState] = useState(null);

  useEffect(() => { client.request('perf.state').then(setState); }, [client]);
  // Poll while recording and visible.
  useEffect(() => {
    if (!active || !state || !state.recording) { return undefined; }
    const t = setInterval(() => client.request('perf.state').then(setState), 1000);
    return () => clearInterval(t);
  }, [client, active, state && state.recording]);

  const toggle = () => client.request(state && state.recording ? 'perf.stop' : 'perf.start').then(setState);
  const s = state;

  return html`<div class="tab-body"><div class="details" style="border-top:0">
    <div class="bar2">
      <button class=${s && s.recording ? 'on rec' : ''} onClick=${toggle}>${s && s.recording ? '■ Stop' : '● Record'}</button>
      <span class="status">${s ? `${s.total} live components` : ''}</span>
    </div>
    <div class="plain hint-line">Record, then repeat a flow (open and close a view a few times). Types that keep growing are leak suspects: they are created but never destroyed.</div>
    ${s && s.samples.length > 1 && html`<div class="spark-wrap"><${Sparkline} samples=${s.samples} /></div>`}

    ${s && html`<details class="sec" open><summary>Growth since recording started <span class="count">(${s.growth.length})</span></summary>
      ${s.growth.length === 0 && html`<div class="plain">No change yet.</div>`}
      ${s.growth.length > 0 && html`<table class="grid mono"><thead><tr><th>xtype</th><th>start</th><th>now</th><th>Δ</th></tr></thead><tbody>
        ${s.growth.map(g => html`<tr key=${g.xtype} class=${g.delta > 0 ? 'grow' : ''}><td>${g.xtype}</td><td>${g.start}</td><td>${g.now}</td><td>${g.delta > 0 ? '+' : ''}${g.delta}</td></tr>`)}
      </tbody></table>`}
    </details>`}

    ${s && s.layouts && html`<details class="sec" open><summary>Layout runs <span class="count">(${s.layouts.count})</span></summary>
      <div class="kv mono"><span class="k">average</span><span>${s.layouts.avg} ms</span><span class="k">slowest</span><span>${s.layouts.max} ms</span></div>
      ${s.layouts.slowest.map((l, i) => html`<div class="kv mono" key=${i}><span class="idt">at ${l.t}s</span><span>${l.duration} ms</span>${l.layouts != null && html`<span class="idt">${l.layouts} layouts</span>`}</div>`)}
    </details>`}
    ${s && !s.layouts && html`<div class="plain">Layout timings are recorded for the classic toolkit (modern lays out with CSS).</div>`}

    ${s && html`<details class="sec"><summary>Most common types <span class="count">(top ${s.top.length})</span></summary>
      ${s.top.map(t => html`<div class="kv mono" key=${t.xtype}><span class="k">${t.xtype}</span><span>${t.count}</span></div>`)}
    </details>`}
  </div></div>`;
}

module.exports = { PerfTab };
