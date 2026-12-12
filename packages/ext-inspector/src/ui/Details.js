'use strict';

const { useState } = require('preact/hooks');
const { html } = require('./html');
const { SaveToSource, configSaveTarget } = require('./SaveToSource');
const { ValueView } = require('./ValueView');
const { Editable } = require('./Editable');
const { ViewModelSection } = require('./ViewModelSection');
const { groupConfigs } = require('./model');

function shortClass(name) {
  return name ? name.split('.').pop() : '';
}

function Section({ title, count, open, children }) {
  return html`<details class="sec" open=${open}>
    <summary>${title}${count != null && html` <span class="count">(${count})</span>`}</summary>
    ${children}
  </details>`;
}

function SourceLink({ api, className, member, label }) {
  if (!className) { return null; }
  return html`<a class="lnk src-link" title=${`Open ${className}${member ? ' → ' + member : ''} in your editor`}
    onClick=${e => { e.stopPropagation(); api.openSource({ className, member }); }}>${label || '↗'}</a>`;
}

function ConfigRow({ c, api, onSet, origin }) {
  // After a live edit, offer to write the value into the source (when it is written there).
  const [pending, setPending] = useState(null);
  const commit = v => onSet(c.name, v).then(() => setPending({ v }));
  const src = c.setOnInstance ? 'instance' : c.appClass ? shortClass(c.defaultFrom) : c.isDefault ? shortClass(c.defaultFrom) : 'runtime';
  return html`<div><div class="kv mono">
    <span class="k">${c.name}</span>
    <${Editable} value=${c.value} nav=${api.nav} onCommit=${commit} />
    <span class="src" title=${c.defaultFrom || ''}>${src}${c.appClass && html` <${SourceLink} api=${api} className=${c.defaultFrom} member=${c.name} />`}</span>
  </div>
  ${pending && html`<${SaveToSource} api=${api} target=${configSaveTarget(c, origin)} value=${pending.v} onClose=${() => setPending(null)} />`}</div>`;
}

function short(path) { return String(path).split('/').pop(); }

// Where the selected component is declared (items config) and, with capture on,
// which code created it at runtime.
function OriginLine({ origin, api, capturing, onToggleCapture }) {
  if (!origin) { return null; }
  const d = origin.declared;
  const c = origin.created;
  return html`<div class="origin mono">
    ${d && html`<div>declared in <a class="lnk" title=${`${d.className} (matched by ${d.via}${d.ambiguous ? ', several candidates' : ''})`}
      onClick=${() => api.openFile(d)}>${short(d.path)}:${d.line}</a>${d.ambiguous ? html` <span class="idt">(first of several matches)</span>` : ''}</div>`}
    ${c && html`<div>created by <a class="lnk" title=${c.frames.map(f => `${f.fn || '(anonymous)'} ${f.path}:${f.line}`).join('\n')}
      onClick=${() => api.openFile(c)}>${c.fn ? c.fn.split('.').pop() + ' ' : ''}${short(c.path)}:${c.line}</a></div>`}
    ${!d && !c && html`<div class="idt">${capturing ? 'created before capture was turned on, or not from app code' : 'created at runtime (not declared in an app class)'}</div>`}
    <label class="chk" title="Record the call stack of every component created from now on (a little overhead)">
      <input type="checkbox" checked=${capturing} onChange=${onToggleCapture} />capture creation call sites</label>
  </div>`;
}

function Details({ details, error, index, api, vmInfo, origin, capturing, onToggleCapture, onChanged }) {
  if (error) { return html`<div class="empty">${error}</div>`; }
  if (!details) { return html`<div class="empty">Select a component in the tree, or use the picker (⌖) to click one on the page.</div>`; }

  const s = details.summary;
  const nav = api.nav;
  const groups = groupConfigs(details.configs);
  const crumbs = (details.path || []).map(id => {
    const e = index.get(id);
    return { id, name: e ? (e.node.xtype || shortClass(e.node.className)) : id };
  });
  // The nearest app (non-Ext) class is what the developer wants to open.
  const appClass = details.classes.find(c => !/^Ext\./.test(c));
  const setConfig = (name, value) => api.client.request('component.set', { id: s.id, name, value }).then(onChanged);

  return html`<div>
    <div class="d-head">
      <div class="name mono">${s.xtype || shortClass(s.className)} <span class="idt">#${s.id}</span>
        ${appClass && html` <${SourceLink} api=${api} className=${appClass} label=${'↗ ' + shortClass(appClass) + '.js'} />`}</div>
      <div class="cls mono">${details.classes.join(' → ')}</div>
      <div class="tags">
        ${s.reference && html`<span class="tag">reference: ${s.reference}</span>`}
        ${s.itemId && s.itemId !== s.id && html`<span class="tag">itemId: ${s.itemId}</span>`}
        ${s.hidden && html`<span class="tag">hidden</span>`}
        ${s.disabled && html`<span class="tag">disabled</span>`}
        ${s.floating && html`<span class="tag">floating</span>`}
        ${s.internal && html`<span class="tag">internal</span>`}
        ${details.rect && !details.rect.visible && html`<span class="tag">not visible</span>`}
        ${details.rect && details.rect.visible && html`<span class="tag">${Math.round(details.rect.width)} × ${Math.round(details.rect.height)}</span>`}
        <span class="tag" title="Also available in the browser console">$ext</span>
      </div>
      ${crumbs.length > 0 && html`<div class="crumbs mono">${crumbs.map(c => html`
        <a onClick=${() => nav.select(c.id)} onMouseEnter=${() => nav.hover(c.id)} onMouseLeave=${() => nav.hover(null)}>${c.name}</a><span>›</span>`)}
        <span>${s.xtype || shortClass(s.className)}</span></div>`}
      <${OriginLine} origin=${origin} api=${api} capturing=${capturing} onToggleCapture=${onToggleCapture} />
    </div>

    <${Section} title="Configs" count=${details.configs.length} open=${true}>
      <div class="plain hint-line">Double-click a value to edit it (calls the real setter).</div>
      ${groups.map(g => html`
        <div key=${g.key}>
          ${g.key === 'default'
            ? html`<details><summary class="grp" style="cursor:pointer">${g.title} (${g.items.length})</summary>
                ${g.items.map(c => html`<${ConfigRow} key=${c.name} c=${c} api=${api} onSet=${setConfig} origin=${origin} />`)}</details>`
            : html`<div class="grp">${g.title} (${g.items.length})</div>
                ${g.items.map(c => html`<${ConfigRow} key=${c.name} c=${c} api=${api} onSet=${setConfig} origin=${origin} />`)}`}
        </div>`)}
      ${groups.length === 0 && html`<div class="plain">This class has no config system entries.</div>`}
    </${Section}>

    ${details.appMembers.length > 0 && html`
      <${Section} title="App class members" count=${details.appMembers.length} open=${true}>
        ${details.appMembers.map(m => html`<div class="kv mono" key=${m.name}>
          <span class="k">${m.name}</span>
          <span class="val"><${ValueView} value=${m.value} nav=${nav} />
            ${m.declared !== undefined && html`<div class="was">declared: <${ValueView} value=${m.declared} nav=${nav} /></div>`}</span>
          <span class="src" title=${m.declaredBy}>${shortClass(m.declaredBy)} <${SourceLink} api=${api} className=${m.declaredBy} member=${m.name} /></span>
        </div>`)}
      </${Section}>`}

    <${ViewModelSection} info=${vmInfo} api=${api} onChanged=${onChanged} />

    <${Section} title="Initial config" count=${Object.keys(details.initialConfig).filter(k => k[0] !== '$').length} open=${false}>
      ${Object.keys(details.initialConfig).filter(k => k[0] !== '$').map(k => html`<div class="kv mono" key=${k}>
        <span class="k">${k}</span><${ValueView} value=${details.initialConfig[k]} nav=${nav} /></div>`)}
    </${Section}>

    ${details.controller && html`
      <${Section} title="Controller" open=${false}>
        <div class="kv mono"><span class="k">controller</span><${ValueView} value=${details.controller} nav=${nav} />
          ${details.controller.className && !/^Ext\./.test(details.controller.className) && html`<span class="src"><${SourceLink} api=${api} className=${details.controller.className} /></span>`}</div>
      </${Section}>`}

    <${Section} title="Class" open=${false}>
      ${details.classes.map(c => html`<div class="kv mono" key=${c}><span class="val">${c}</span><span class="src"><${SourceLink} api=${api} className=${c} /></span></div>`)}
      <div class="kv mono"><span class="k">xtypes</span><span class="val">${details.xtypes.join(', ')}</span></div>
      ${details.mixins.length > 0 && html`<div class="kv mono"><span class="k">mixins</span><span class="val">${details.mixins.join(', ')}</span></div>`}
    </${Section}>
  </div>`;
}

module.exports = { Details };
