'use strict';

const { isAlive, safe } = require('./tree');

// Performance view: live component counts over time (to spot leaks: views that
// are created on every navigation but never destroyed) and, in classic, layout
// run timings. Sampling only runs while recording.
function createPerfRecorder({ Ext, layoutHook, now, intervalMs, maxSamples }) {
  const clock = now || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const every = intervalMs || 1000;
  const keep = maxSamples || 300;
  let recording = false;
  let timer = null;
  let t0 = 0;
  let samples = [];
  let baseline = new Map();
  let latest = new Map();
  let layouts = { count: 0, total: 0, max: 0, slowest: [] };
  let unhookLayouts = null;

  function countByType() {
    const by = new Map();
    let total = 0;
    safe(() => Ext.ComponentManager.getAll(), []).forEach(c => {
      if (!isAlive(c)) { return; }
      total++;
      const key = c.xtype || c.$className || '?';
      by.set(key, (by.get(key) || 0) + 1);
    });
    return { total, by };
  }

  function sample() {
    const { total, by } = countByType();
    latest = by;
    samples.push({ t: Math.round((clock() - t0) / 100) / 10, total });
    if (samples.length > keep) { samples.splice(0, samples.length - keep); }
  }

  function onLayout(info) {
    if (!recording) { return; }
    layouts.count++;
    layouts.total += info.duration;
    layouts.max = Math.max(layouts.max, info.duration);
    layouts.slowest.push({ t: Math.round((clock() - t0) / 100) / 10, duration: info.duration, layouts: info.layouts });
    layouts.slowest.sort((a, b) => b.duration - a.duration);
    if (layouts.slowest.length > 10) { layouts.slowest.length = 10; }
  }

  function state() {
    // Before the first recording, show the current population.
    if (!recording && !samples.length) { latest = countByType().by; }
    // Growth is relative to the baseline taken when recording started.
    const keys = samples.length ? new Set([...baseline.keys(), ...latest.keys()]) : new Set();
    const growth = [];
    keys.forEach(k => {
      const start = baseline.get(k) || 0;
      const nowCount = latest.get(k) || 0;
      if (nowCount !== start) { growth.push({ xtype: k, start, now: nowCount, delta: nowCount - start }); }
    });
    growth.sort((a, b) => b.delta - a.delta);
    const top = [...latest.entries()].map(([xtype, count]) => ({ xtype, count })).sort((a, b) => b.count - a.count).slice(0, 15);
    return {
      recording,
      samples: samples.slice(),
      total: samples.length ? samples[samples.length - 1].total : countByType().total,
      growth: growth.slice(0, 20),
      top,
      layouts: unhookLayouts || layouts.count ? {
        count: layouts.count,
        avg: layouts.count ? Math.round(layouts.total / layouts.count * 10) / 10 : 0,
        max: layouts.max,
        slowest: layouts.slowest.slice()
      } : null
    };
  }

  return {
    start() {
      if (!recording) {
        recording = true;
        t0 = clock();
        samples = [];
        layouts = { count: 0, total: 0, max: 0, slowest: [] };
        baseline = countByType().by;
        sample();
        timer = setInterval(sample, every);
        unhookLayouts = layoutHook ? layoutHook.subscribe(onLayout) : null;
      }
      return state();
    },
    stop() {
      if (recording) {
        sample();
        recording = false;
        clearInterval(timer);
        timer = null;
        if (unhookLayouts) { unhookLayouts(); unhookLayouts = null; }
      }
      return state();
    },
    state,
    dispose() { this.stop(); }
  };
}

module.exports = { createPerfRecorder };
