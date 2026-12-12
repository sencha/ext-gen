'use strict';

// Reads the running app's Ext theme so the inspector can match it ("App" theme).
// Material/modern themes publish CSS variables on :root (--base-color,
// --background-color, --color, --dark-mode...). Other themes (classic
// Triton/Neptune...) don't, so fall back to sampling computed colors of
// well-known Ext elements.

function parseColor(c) {
  if (!c || typeof c !== 'string') { return null; }
  const s = c.trim().toLowerCase();
  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) { h = h.split('').map(x => x + x).join(''); }
    const n = parseInt(h.slice(0, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a };
  }
  m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/.exec(s);
  if (m) {
    const a = m[4] == null ? 1 : (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
    return { r: +m[1], g: +m[2], b: +m[3], a };
  }
  return null;
}

// WCAG relative luminance (0 = black, 1 = white).
function luminance(c) {
  const p = typeof c === 'string' ? parseColor(c) : c;
  if (!p) { return null; }
  const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(p.r) + 0.7152 * f(p.g) + 0.0722 * f(p.b);
}

function isOpaque(c) {
  const p = parseColor(c);
  return !!p && p.a > 0.5;
}

function readAppTheme(Ext, win) {
  const doc = win && win.document;
  if (!doc || typeof win.getComputedStyle !== 'function') { return null; }
  const root = win.getComputedStyle(doc.documentElement);
  const cssVar = name => (root.getPropertyValue(name) || '').trim() || null;
  const sample = (selectors, prop) => {
    for (const sel of selectors) {
      const el = doc.querySelector(sel);
      if (!el) { continue; }
      const v = win.getComputedStyle(el)[prop];
      if (prop !== 'backgroundColor' || isOpaque(v)) { return v; }
    }
    return null;
  };

  const fromVars = !!cssVar('--base-color');
  const accent = cssVar('--base-color') ||
    sample(['.x-panel-header-default', '.x-panel-header', '.x-titlebar', '.x-toolbar-default', '.x-btn-default-small'], 'backgroundColor');
  const background = cssVar('--background-color') ||
    sample(['.x-panel-body-default', '.x-panel-body', '.x-viewport', '.x-body', 'body'], 'backgroundColor');
  const foreground = cssVar('--color') || sample(['.x-panel-body-default', '.x-panel-body', '.x-body', 'body'], 'color');
  const darkVar = cssVar('--dark-mode');
  const bgLum = luminance(background);
  const dark = darkVar === 'true' || (darkVar !== 'false' && bgLum != null && bgLum < 0.35);

  return {
    themeName: (Ext && Ext.manifest && Ext.manifest.theme) || null,
    source: fromVars ? 'css-variables' : 'computed-styles',
    accent: isOpaque(accent) ? accent : null,
    background: isOpaque(background) ? background : null,
    foreground: foreground || null,
    divider: cssVar('--divider-color'),
    selected: cssVar('--selected-background-color'),
    dark
  };
}

module.exports = { readAppTheme, parseColor, luminance, isOpaque };
