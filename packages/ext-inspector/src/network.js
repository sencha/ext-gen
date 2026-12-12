'use strict';

const { serialize } = require('./serialize');
const { safe } = require('./tree');

const BODY_PREVIEW = 2000;

function preview(text) {
  if (text == null) { return null; }
  const s = String(text);
  return s.length > BODY_PREVIEW ? s.slice(0, BODY_PREVIEW) + `… (${s.length} chars)` : s;
}

// Logs Ext.Ajax traffic (which store/proxy requests go through), attributing
// each request to the store whose proxy issued it. Listeners are only attached
// while recording.
function createNetworkRecorder({ Ext, emit, refFor, now, flushMs }) {
  const clock = now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const started = new WeakMap(); // request options -> { t, seq }
  let recording = false;
  let pending = [];
  let timer = null;
  let seq = 0;
  let t0 = 0;
  let inFlight = 0;
  let detach = null;

  const ajax = () => safe(() => (Ext.Ajax && typeof Ext.Ajax.on === 'function' ? Ext.Ajax : null), null);

  function flush() {
    timer = null;
    if (!pending.length) { return; }
    const entries = pending;
    pending = [];
    emit('network.batch', { entries });
  }

  function storeOf(options) {
    const store = safe(() => options.operation && (options.operation.getInternalScope
      ? options.operation.getInternalScope() : options.operation._internalScope), null);
    if (!store || !store.isStore) { return null; }
    return { ref: refFor(store), storeId: safe(() => store.getStoreId(), store.storeId) || null, className: store.$className || null };
  }

  function requestBody(o) {
    if (o.jsonData != null) { return preview(typeof o.jsonData === 'string' ? o.jsonData : JSON.stringify(o.jsonData)); }
    if (o.xmlData != null) { return preview(String(o.xmlData)); }
    if (o.rawData != null) { return preview(String(o.rawData)); }
    return null;
  }

  function onBefore(conn, options) {
    if (!recording || !options) { return; }
    inFlight++;
    started.set(options, { t: clock(), seq: ++seq });
  }

  function onDone(ok) {
    return function (conn, response, options) {
      if (!recording || !options) { return; }
      const s = started.get(options);
      if (s) { inFlight = Math.max(0, inFlight - 1); started.delete(options); }
      const r = response || {};
      // Proxies request responseType "json": the payload is in responseJson, not responseText.
      const body = r.responseText != null ? String(r.responseText)
        : (r.responseJson != null ? safe(() => JSON.stringify(r.responseJson), null) : null);
      pending.push({
        seq: s ? s.seq : ++seq,
        t: Math.round(((s ? s.t : clock()) - t0) * 10) / 10,
        duration: s ? Math.round((clock() - s.t) * 10) / 10 : null,
        method: String(options.method || (options.params || options.jsonData ? 'POST' : 'GET')).toUpperCase(),
        url: String(options.url || ''),
        params: serialize(options.params || null, { depth: 2, maxKeys: 30, maxString: 300 }),
        requestBody: requestBody(options),
        ok: ok && !r.aborted && !r.timedout,
        status: r.status == null ? null : r.status,
        statusText: r.statusText || (r.timedout ? 'timed out' : r.aborted ? 'aborted' : null),
        size: body != null ? body.length : null,
        responseBody: preview(body),
        action: options.action || null,
        store: storeOf(options)
      });
      if (timer === null) { timer = setTimeout(flush, flushMs == null ? 150 : flushMs); }
    };
  }

  return {
    start() {
      const a = ajax();
      if (!a) { return { recording: false, available: false }; }
      if (recording) { return { recording: true, available: true }; }
      recording = true;
      t0 = clock();
      seq = 0;
      inFlight = 0;
      const done = onDone(true);
      const fail = onDone(false);
      a.on('beforerequest', onBefore);
      a.on('requestcomplete', done);
      a.on('requestexception', fail);
      detach = () => { a.un('beforerequest', onBefore); a.un('requestcomplete', done); a.un('requestexception', fail); };
      return { recording: true, available: true };
    },
    stop() {
      recording = false;
      if (detach) { detach(); detach = null; }
      if (timer !== null) { clearTimeout(timer); }
      flush();
      return { recording: false, available: !!ajax() };
    },
    state: () => ({ recording, inFlight, available: !!ajax() }),
    dispose() { this.stop(); }
  };
}

module.exports = { createNetworkRecorder };
