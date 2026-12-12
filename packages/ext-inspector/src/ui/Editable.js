'use strict';

const { useState } = require('preact/hooks');
const { html } = require('./html');
const { ValueView } = require('./ValueView');

function isPrimitive(v) {
  return v === null || ['string', 'number', 'boolean'].includes(typeof v);
}

// Parses editor text back into the type of the value being edited.
function parseAs(original, text) {
  if (typeof original === 'number') {
    const n = Number(text);
    if (text.trim() === '' || Number.isNaN(n)) { throw new Error('Not a number'); }
    return n;
  }
  if (typeof original === 'boolean') {
    if (text === 'true' || text === 'false') { return text === 'true'; }
    throw new Error('Use true or false');
  }
  if (typeof original === 'string') { return text; }
  // null: accept JSON literals, otherwise keep the text as a string.
  try { return JSON.parse(text); } catch (e) { return text; }
}

// Shows a value; primitives can be edited with a double-click. onCommit(value)
// returns a promise; a rejection keeps the editor open and shows the error.
function Editable({ value, onCommit, nav }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState(null);

  if (!onCommit || !isPrimitive(value)) { return html`<${ValueView} value=${value} nav=${nav} />`; }

  if (!editing) {
    return html`<span class="editable" title="Double-click to edit"
      onDblClick=${() => { setText(typeof value === 'string' ? value : JSON.stringify(value)); setError(null); setEditing(true); }}>
      <${ValueView} value=${value} nav=${nav} /></span>`;
  }

  // Read the live input value: state from onInput may not have re-rendered yet.
  const commit = raw => {
    let next;
    try { next = parseAs(value, raw); } catch (e) { setError(e.message); return; }
    Promise.resolve(onCommit(next)).then(() => setEditing(false), e => setError(e.message));
  };
  return html`<span class="editing">
    <input class="mono" value=${text} autofocus
      onInput=${e => setText(e.currentTarget.value)}
      onKeyDown=${e => { if (e.key === 'Enter') { commit(e.currentTarget.value); } else if (e.key === 'Escape') { setEditing(false); } }}
      onBlur=${() => setEditing(false)}
      ref=${el => el && !el.dataset.focused && (el.dataset.focused = '1', el.focus(), el.select())} />
    ${error && html`<span class="err">${error}</span>`}
  </span>`;
}

module.exports = { Editable, parseAs, isPrimitive };
