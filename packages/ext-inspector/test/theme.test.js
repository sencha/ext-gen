'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readAppTheme, parseColor, luminance, isOpaque } = require('../src/theme');

test('parseColor / luminance / isOpaque', () => {
  assert.deepEqual(parseColor('#2196f3'), { r: 33, g: 150, b: 243, a: 1 });
  assert.deepEqual(parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parseColor('rgba(0, 0, 0, 0)'), { r: 0, g: 0, b: 0, a: 0 });
  assert.deepEqual(parseColor('rgb(9 96 165 / 50%)'), { r: 9, g: 96, b: 165, a: 0.5 });
  assert.equal(parseColor('red'), null);
  assert.equal(Math.round(luminance('#ffffff') * 100), 100);
  assert.equal(luminance('#000'), 0);
  assert.equal(isOpaque('rgba(0, 0, 0, 0)'), false);
  assert.equal(isOpaque('#fafafa'), true);
});

function fakeWin(rootVars, elements) {
  const doc = {
    documentElement: { __vars: rootVars },
    querySelector: sel => (elements[sel] ? { __style: elements[sel] } : null)
  };
  return {
    document: doc,
    getComputedStyle: el => (el.__vars
      ? { getPropertyValue: n => el.__vars[n] || '' }
      : el.__style)
  };
}

test('readAppTheme: material CSS variables', () => {
  const win = fakeWin({ '--base-color': '#2196f3', '--background-color': '#fafafa', '--color': '#111', '--dark-mode': 'false', '--divider-color': '#e2e2e2' }, {});
  const t = readAppTheme({ manifest: { theme: 'theme-material' } }, win);
  assert.deepEqual(t, { themeName: 'theme-material', source: 'css-variables', accent: '#2196f3', background: '#fafafa', foreground: '#111', divider: '#e2e2e2', selected: null, dark: false });
});

test('readAppTheme: classic themes without variables use computed styles; dark detected by luminance', () => {
  const win = fakeWin({}, {
    '.x-panel-header': { backgroundColor: 'rgba(0, 0, 0, 0)' },           // transparent: skipped
    '.x-toolbar-default': { backgroundColor: 'rgb(94, 153, 204)' },
    '.x-panel-body': { backgroundColor: 'rgb(30, 30, 30)', color: 'rgb(230, 230, 230)' }
  });
  const t = readAppTheme({ manifest: { theme: 'theme-graphite' } }, win);
  assert.equal(t.source, 'computed-styles');
  assert.equal(t.accent, 'rgb(94, 153, 204)');
  assert.equal(t.background, 'rgb(30, 30, 30)');
  assert.equal(t.foreground, 'rgb(230, 230, 230)');
  assert.equal(t.dark, true);
});

test('readAppTheme: no DOM -> null', () => {
  assert.equal(readAppTheme({}, {}), null);
});
