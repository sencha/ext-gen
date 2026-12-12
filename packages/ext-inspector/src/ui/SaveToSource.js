'use strict';

const { useState } = require('preact/hooks');
const { html } = require('./html');

function short(file) { return String(file || '').split('/').pop(); }

// Where an edited value is written in the app's source, or null if it isn't
// (runtime values, framework defaults, inline view models...).
//   config row: instance value -> its declaration; app-class default -> that class
function configSaveTarget(c, origin) {
  if (c.setOnInstance) {
    const d = origin && origin.declared;
    if (d && !d.ambiguous) {
      return { file: d.path, label: short(d.path), edit: { target: 'declaration', at: { line: d.line, column: d.column }, path: [c.name] } };
    }
    return null;
  }
  if (c.appClass && c.defaultFrom) {
    return { label: c.defaultFrom.split('.').pop() + '.js', edit: { target: 'class', className: c.defaultFrom, path: [c.name] } };
  }
  return null;
}

function viewModelSaveTarget(vm, key) {
  if (!vm.className || /^Ext\./.test(vm.className)) { return null; }
  return { label: vm.className.split('.').pop() + '.js', edit: { target: 'class', className: vm.className, path: ['data', key] } };
}

// Shown after a live edit: preview the source change, then write it.
function SaveToSource({ api, target, value, onClose }) {
  const [st, setSt] = useState({ step: 'idle' });
  const request = extra => api.client.request('source.save', Object.assign({ file: target.file, edit: target.edit, value }, extra));

  if (!target) {
    return html`<div class="save-box idt">Live only: this value is not written in your source, so it can't be saved.
      <a class="lnk" onClick=${onClose}>dismiss</a></div>`;
  }
  const preview = () => {
    setSt({ step: 'loading' });
    request({ dryRun: true }).then(r => setSt({ step: r.unchanged ? 'same' : 'preview', r }), e => setSt({ step: 'error', message: e.message }));
  };
  const write = () => {
    const r = st.r;
    setSt({ step: 'writing', r });
    request({ version: r.version }).then(done => {
      api.notify(`Saved to ${done.file}:${done.line}. The page reloads once Sencha Cmd has rebuilt.`);
      onClose();
    }, e => setSt({ step: 'error', message: e.message }));
  };

  if (st.step === 'idle' || st.step === 'loading') {
    return html`<div class="save-box">
      <button class="save-btn" disabled=${st.step === 'loading'} onClick=${preview}>${st.step === 'loading' ? 'Checking…' : `Save to ${target.label}…`}</button>
      <a class="lnk idt" onClick=${onClose}>keep live only</a></div>`;
  }
  if (st.step === 'same') {
    return html`<div class="save-box idt">The source already has this value. <a class="lnk" onClick=${onClose}>dismiss</a></div>`;
  }
  if (st.step === 'error') {
    return html`<div class="save-box err-text">${st.message} <a class="lnk" onClick=${onClose}>dismiss</a></div>`;
  }
  const r = st.r;
  return html`<div class="save-box">
    <div class="idt">${r.file}:${r.line}</div>
    <div class="diff mono"><div class="del">- ${r.before.trim()}</div><div class="add">+ ${r.after != null ? r.after.trim() : r.newRaw}</div></div>
    <button class="save-btn" disabled=${st.step === 'writing'} onClick=${write}>${st.step === 'writing' ? 'Saving…' : 'Write to file'}</button>
    <a class="lnk idt" onClick=${onClose}>cancel</a>
  </div>`;
}

module.exports = { SaveToSource, configSaveTarget, viewModelSaveTarget };
