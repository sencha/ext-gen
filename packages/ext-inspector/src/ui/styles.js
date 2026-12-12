'use strict';

// Scoped to the overlay's shadow root, so neither the app theme nor these
// styles can leak across.
module.exports.CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.xi {
  --bg: #ffffff; --bg2: #f6f8fa; --bg3: #eaeef2; --fg: #1f2328; --dim: #656d76; --line: #d0d7de;
  --accent: #0969da; --accent-bg: #ddf4ff; --match: #9a6700; --match-bg: #fff8c5;
  --str: #0a3069; --num: #0550ae; --kw: #8250df; --ref: #116329; --warn: #9a6700;
  --hl: rgba(9,105,218,.15); --hl-line: #0969da;
  font: 12px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: var(--fg);
}
/* The theme is chosen in JS (System / Light / Dark / App) and applied as a class. */
.xi.dark {
  --bg: #0d1117; --bg2: #161b22; --bg3: #21262d; --fg: #e6edf3; --dim: #8d96a0; --line: #30363d;
  --accent: #4493f8; --accent-bg: #172f4c; --match: #e3b341; --match-bg: #3b2e0a;
  --str: #a5d6ff; --num: #79c0ff; --kw: #d2a8ff; --ref: #7ee787; --warn: #e3b341;
  --hl: rgba(68,147,248,.18); --hl-line: #4493f8;
}
/* "App" theme: surfaces and accent come from the app's Ext theme (set inline as
   --app-*), secondary shades are derived from them. */
.xi.app {
  --bg: var(--app-bg); --fg: var(--app-fg); --accent: var(--app-accent); --hl-line: var(--app-accent);
  --bg2: color-mix(in srgb, var(--app-fg) 4%, var(--app-bg));
  --bg3: color-mix(in srgb, var(--app-fg) 9%, var(--app-bg));
  --line: var(--app-line, color-mix(in srgb, var(--app-fg) 16%, var(--app-bg)));
  --dim: color-mix(in srgb, var(--app-fg) 58%, var(--app-bg));
  --accent-bg: color-mix(in srgb, var(--app-accent) 18%, var(--app-bg));
  --hl: color-mix(in srgb, var(--app-accent) 16%, transparent);
}
.theme-select { font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: 2px 4px; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; }
button { font: inherit; color: inherit; background: none; border: 1px solid transparent; border-radius: 6px; padding: 3px 7px; cursor: pointer; }
button:hover { background: var(--bg3); }
button.on { background: var(--accent-bg); color: var(--accent); border-color: var(--accent); }
button:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }

.launcher { position: fixed; right: 14px; bottom: 14px; display: flex; gap: 6px; align-items: center;
  background: var(--fg); color: var(--bg); border-radius: 999px; padding: 6px 12px; box-shadow: 0 4px 14px rgba(0,0,0,.25); }
.launcher:hover { background: var(--fg); opacity: .9; }

.panel { position: fixed; top: 0; right: 0; bottom: 0; display: flex; flex-direction: column;
  background: var(--bg); border-left: 1px solid var(--line); box-shadow: -6px 0 24px rgba(0,0,0,.15); }
.resize { position: absolute; left: -3px; top: 0; bottom: 0; width: 6px; cursor: ew-resize; }
.bar { display: flex; align-items: center; gap: 4px; padding: 6px 8px; border-bottom: 1px solid var(--line); background: var(--bg2); }
.bar .title { font-weight: 600; }
.bar .env { color: var(--dim); margin-right: auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.warn { padding: 4px 8px; color: var(--warn); border-bottom: 1px solid var(--line); }
.search { display: flex; gap: 4px; padding: 6px 8px; border-bottom: 1px solid var(--line); }
.search input { flex: 1; min-width: 0; font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: 4px 8px; }
.search .err { color: var(--warn); padding: 0 8px 6px; }
.status { color: var(--dim); padding: 2px 8px 6px; }

.split { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.tree { flex: 1 1 45%; overflow: auto; min-height: 80px; padding: 2px 0; }
.details { flex: 1 1 55%; overflow: auto; border-top: 1px solid var(--line); min-height: 80px; }

.row { display: flex; align-items: center; gap: 4px; padding: 1px 8px; white-space: nowrap; cursor: default; }
.row:hover { background: var(--bg2); }
.row.sel { background: var(--accent-bg); }
.row.match .xt { color: var(--match); background: var(--match-bg); border-radius: 3px; }
.row.dim { opacity: .55; }
.tw { width: 14px; flex: none; text-align: center; color: var(--dim); cursor: pointer; user-select: none; }
.xt { color: var(--kw); }
.lbl { color: var(--str); overflow: hidden; text-overflow: ellipsis; }
.idt { color: var(--dim); }
.tag { color: var(--dim); border: 1px solid var(--line); border-radius: 4px; padding: 0 4px; font-size: 10.5px; }

.d-head { padding: 8px; border-bottom: 1px solid var(--line); }
.d-head .name { font-size: 13px; font-weight: 600; }
.d-head .cls { color: var(--dim); word-break: break-all; }
.d-head .tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.crumbs { display: flex; flex-wrap: wrap; gap: 2px; margin-top: 6px; color: var(--dim); }
.crumbs a { color: var(--accent); cursor: pointer; }
.empty { padding: 16px 8px; color: var(--dim); }

details.sec { border-bottom: 1px solid var(--line); }
details.sec > summary { cursor: pointer; padding: 5px 8px; font-weight: 600; background: var(--bg2); list-style: none; }
details.sec > summary::-webkit-details-marker { display: none; }
details.sec > summary::before { content: "▸"; display: inline-block; width: 12px; color: var(--dim); }
details.sec[open] > summary::before { content: "▾"; }
details.sec > summary .count { color: var(--dim); font-weight: 400; }
.grp { padding: 4px 8px 2px; color: var(--dim); font-size: 11px; font-weight: 600; }
.kv { display: flex; gap: 6px; padding: 1px 8px 1px 16px; align-items: baseline; }
.kv .k { color: var(--kw); flex: none; }
.kv .src { color: var(--dim); margin-left: auto; flex: none; font-size: 10.5px; padding-left: 8px; }
.kv .was { color: var(--dim); }
.val { min-width: 0; overflow-wrap: anywhere; }
.val .s { color: var(--str); }
.val .n { color: var(--num); }
.val .kw { color: var(--kw); }
.val .ref { color: var(--ref); cursor: pointer; text-decoration: underline dotted; }
.val .dimv { color: var(--dim); }
.val .tg { cursor: pointer; color: var(--dim); user-select: none; }
.val .kids { padding-left: 14px; border-left: 1px dotted var(--line); margin-left: 3px; }
.plain { padding: 2px 8px 6px 16px; color: var(--dim); }
.hint-line { font-size: 11px; padding-top: 4px; }

/* panel mode (DevTools extension): fill the document */
.xi.as-panel { position: fixed; inset: 0; background: var(--bg); }
.xi.as-panel .panel { position: absolute; inset: 0; border-left: 0; box-shadow: none; }

/* tabs */
.tabs { display: flex; gap: 2px; padding: 4px 8px 0; border-bottom: 1px solid var(--line); background: var(--bg2); }
.tab { border-radius: 6px 6px 0 0; border: 1px solid transparent; border-bottom: 0; margin-bottom: -1px; }
.tab.on { background: var(--bg); color: var(--fg); border-color: var(--line); }
.tab-wrap { flex: 1; min-height: 0; flex-direction: column; }
.tab-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.bar2 { display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-bottom: 1px solid var(--line); }
.bar2 .status { padding: 0; margin-right: auto; }
.chk { display: inline-flex; gap: 3px; align-items: center; color: var(--dim); }
button.rec { color: #cf222e; border-color: #cf222e; background: transparent; }
button[disabled] { opacity: .4; cursor: default; }
.list { flex: 1 1 40%; overflow: auto; min-height: 60px; padding: 2px 0; }
.list.events { flex: 1; }
.ev { display: flex; gap: 6px; padding: 1px 8px; white-space: nowrap; align-items: baseline; }
.ev:hover { background: var(--bg2); }
.ev .t { width: 56px; text-align: right; flex: none; }
.ev .args { overflow: hidden; text-overflow: ellipsis; }
a.lnk { color: var(--accent); cursor: pointer; text-decoration: none; }
a.lnk:hover { text-decoration: underline; }
.src-link { margin-left: 4px; }

/* records grid */
.grid-wrap { overflow: auto; }
table.grid { border-collapse: collapse; width: max-content; min-width: 100%; }
table.grid th, table.grid td { border-bottom: 1px solid var(--line); padding: 2px 8px; text-align: left; vertical-align: top; max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
table.grid th { position: sticky; top: 0; background: var(--bg2); color: var(--dim); font-weight: 600; }
table.grid td.mod { background: var(--match-bg); }
table.grid tr.phantom td { font-style: italic; }

/* inline editing */
.editable { cursor: text; border-radius: 3px; }
.editable:hover { outline: 1px dashed var(--line); }
.editing input { font: inherit; color: var(--fg); background: var(--bg); border: 1px solid var(--accent); border-radius: 4px; padding: 0 4px; min-width: 120px; }
.editing .err { color: var(--warn); margin-left: 6px; }

/* network / app / perf tabs */
.ev.net { cursor: pointer; }
.ev.net.sel { background: var(--accent-bg); }
.ev.net .url { overflow: hidden; text-overflow: ellipsis; flex: 1; min-width: 0; }
.ev.net .n { color: var(--num); }
.err-text, .ev.net.fail .url { color: #cf222e; }
.xi.dark .err-text, .xi.dark .ev.net.fail .url { color: #ff7b72; }
pre.body { margin: 0; padding: 6px 8px 8px 16px; white-space: pre-wrap; word-break: break-all; max-height: 320px; overflow: auto; }
.route { border-bottom: 1px dashed var(--line); padding: 2px 0; }
.route.match { background: var(--accent-bg); }
.kv.sub { padding-left: 28px; }
.origin { margin-top: 6px; display: flex; flex-direction: column; gap: 2px; }
.spark-wrap { padding: 6px 8px; }
svg.spark { width: 100%; height: 60px; display: block; background: var(--bg2); border-radius: 4px; }
.spark-axis { display: flex; justify-content: space-between; color: var(--dim); font-size: 10.5px; }
table.grid tr.grow td:last-child { color: #cf222e; font-weight: 600; }
.tabs { flex-wrap: wrap; }

/* save to source */
.save-box { margin: 2px 8px 4px 16px; padding: 4px 6px; border: 1px dashed var(--line); border-radius: 6px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.save-btn { border-color: var(--accent); color: var(--accent); }
.diff { flex-basis: 100%; white-space: pre-wrap; word-break: break-all; }
.diff .del { color: #cf222e; }
.diff .add { color: #1a7f37; }
.xi.dark .diff .del { color: #ff7b72; }
.xi.dark .diff .add { color: #7ee787; }

.toast { position: absolute; left: 8px; right: 8px; bottom: 8px; padding: 6px 10px; border-radius: 6px;
  background: var(--fg); color: var(--bg); box-shadow: 0 4px 14px rgba(0,0,0,.25); }
.toast.warn { background: var(--match-bg); color: var(--match); border: 1px solid var(--match); }
`;
