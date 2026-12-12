'use strict';

const { html } = require('./html');
const { ValueView } = require('./ValueView');
const { Editable } = require('./Editable');
const { useState } = require('preact/hooks');
const { SaveToSource, viewModelSaveTarget } = require('./SaveToSource');

// One editable data key; after a live edit, offers to save it to the view model class.
function DataRow({ vm, k, api, set }) {
  const [pending, setPending] = useState(null);
  return html`<div><div class="kv mono">
    <span class="k">${k}</span><${Editable} value=${vm.data[k]} nav=${api.nav} onCommit=${v => set(vm, k)(v).then(() => setPending({ v }))} /></div>
    ${pending && html`<${SaveToSource} api=${api} target=${viewModelSaveTarget(vm, k)} value=${pending.v} onClose=${() => setPending(null)} />`}</div>`;
}

function shortClass(name) { return name ? name.split('.').pop() : ''; }

// Bindings of the selected component plus the view model chain it binds against.
function ViewModelSection({ info, api, onChanged }) {
  if (!info) { return null; }
  const set = (vm, path) => value => api.client.request('viewmodel.set', { ref: vm.ref, path, value }).then(onChanged);

  return html`<details class="sec" open>
    <summary>ViewModel${info.inherited ? html` <span class="count">(inherited)</span>` : ''}</summary>
    ${info.bindings.length > 0 && html`
      <div class="grp">Bindings (${info.bindings.length})</div>
      ${info.bindings.map(b => html`<div class="kv mono" key=${b.config}>
        <span class="k">${b.config}</span>
        <span class="dimv">${typeof b.descriptor === 'string' ? b.descriptor : JSON.stringify(b.descriptor)}</span>
        <span>=</span><${ValueView} value=${b.value} nav=${api.nav} />
      </div>`)}`}
    ${info.chain.map((vm, i) => html`<div key=${vm.ref || i}>
      <div class="grp">
        ${i === 0 ? '' : 'parent: '}${shortClass(vm.className)}
        ${vm.owner && html` on <a class="lnk" onClick=${() => api.nav.select(vm.owner.id)}>${vm.owner.xtype || vm.owner.id}</a>`}
        ${vm.className && !/^Ext\./.test(vm.className) && html` <a class="lnk" title="Open in editor" onClick=${() => api.openSource({ className: vm.className })}>↗</a>`}
      </div>
      ${Object.keys(vm.data).length === 0 && html`<div class="plain">no own data</div>`}
      ${Object.keys(vm.data).map(k => html`<${DataRow} key=${'d' + k} vm=${vm} k=${k} api=${api} set=${set} />`)}
      ${vm.formulas.map(f => html`<div class="kv mono" key=${'f' + f.name}>
        <span class="k">${f.name}</span><${ValueView} value=${f.value} nav=${api.nav} /><span class="src">formula</span></div>`)}
      ${vm.stores.map(s => html`<div class="kv mono" key=${'s' + s.name}>
        <span class="k">${s.name}</span><${ValueView} value=${s.store} nav=${api.nav} /><span class="src">store</span></div>`)}
    </div>`)}
  </details>`;
}

module.exports = { ViewModelSection };
