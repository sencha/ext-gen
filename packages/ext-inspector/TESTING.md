# Testing the Ext Inspector

There are two kinds of tests:

* **Unit tests:** `npm test` in this folder runs about 85 tests in a few
  seconds, with no browser and no Ext. Run them after every change.
* **Manual checks:** the checklist below. Run it before a release, against a
  freshly generated app on each toolkit (modern and classic).

## 1. Get a test app

Until `@sencha/ext-inspector` is published, point ext-gen at a local build:

```sh
cd packages/ext-inspector && npm pack            # -> sencha-ext-inspector-<version>.tgz
cd /some/scratch/folder                          # outside the repo
EXT_INSPECTOR_SPEC=file:/abs/path/to/sencha-ext-inspector-<version>.tgz \
  node /path/to/ext-gen/packages/ext-gen/ext-gen.js app -t moderndesktop -n InspectorDemo
EXT_INSPECTOR_SPEC=file:/abs/path/to/sencha-ext-inspector-<version>.tgz \
  node /path/to/ext-gen/packages/ext-gen/ext-gen.js app -t classicdesktop -n InspectorDemoClassic
cd inspector-demo && npm start                   # opens http://localhost:1962
```

After publishing, just run `ext-gen app MyApp` and `npm start`.

Check that `package.json` lists `@sencha/ext-inspector` in `devDependencies`
and has `--env inspector=yes` on the `dev` script(s) only.

## 2. Manual checklist

Run each item on the modern app, then repeat on the classic app. The expected
result is in italics.

**Opening**
- [ ] Click **⚙ Ext** at the bottom right, or press Ctrl+Shift+E
  (Cmd+Shift+E on macOS). *The panel opens on the right.* Press the hotkey
  again. *It closes.*
- [ ] Reload the page. *The panel's open/closed state, width, tab and theme
  are remembered.*
- [ ] Type into the panel's search box. *Nothing happens in the app (key
  presses don't reach Ext).*

**Components**
- [ ] *The tree shows viewport → main view → …; hidden message box and
  tooltip are listed last.* Hover a row. *The component is outlined on the
  page.*
- [ ] Click **⌖**, then click a grid cell or button in the app. *It is
  selected in the tree, and the app does **not** react to the click (no row
  editor, no button action).* Press Esc while picking. *Picking stops.*
- [ ] Filter by text (for example `button`), then switch on **CQ** and enter
  `button[reference]`. *Matches are highlighted with their ancestors.* Enter
  an invalid selector such as `[[`. *An error is shown.*
- [ ] Select a component. *The details show the class chain, breadcrumb,
  "declared in File.js:line" (when declared in an app class), and configs
  grouped as set on instance / from app classes / changed at runtime /
  framework defaults.*
- [ ] Type `$ext` in the browser console. *It is the selected component.*
- [ ] Turn on **capture creation call sites**, then navigate to another view
  (Home ↔ Personnel). Select the new view. *"created by …Controller.js:N"
  appears.*

**Open in editor** (your editor must be running)
- [ ] Click **↗ ClassName.js** in the details, an **↗** next to an app-class
  config, and "declared in …". *The file opens at that line. Without an editor,
  a toast appears and a `file:line` link is printed in the console.*

**Live edit and save to source**
- [ ] Double-click a config value (for example a button's `iconCls`), change
  it, press Enter. *The app updates immediately.*
- [ ] Click **Save to File.js…**. *A preview shows the exact `- old` / `+ new`
  line.* Click **Write to file**. *Only that line changes on disk (check
  `git diff`), the page reloads after Sencha Cmd rebuilds, and the new value
  persists.*
- [ ] Edit a runtime value such as `keyMapEnabled`. *The panel says "Live only"
  and offers no save.*
- [ ] Edit a view model data value. *The app updates; Save offers the view
  model class file.*
- [ ] Revert your test edits with `git checkout` in the test app (or keep the
  app disposable).

**Data**
- [ ] Open **Data**. *Stores are listed, including the real store behind a
  grouped grid.* Select one. *Its records show in a grid with the model
  fields.* Double-click a cell and change it. *The app's grid updates, and the
  cell and row are marked modified.*

**Network**
- [ ] Press **● Record**, then trigger store loads in the app (or run
  `Ext.Ajax.request({ url: 'missing.json' })` in the console). *Requests appear
  with method, status, store and timing; the failing one is red.* Select one.
  *Parameters and the pretty-printed response are shown.* Stop recording.

**Events**
- [ ] **● Record**, use the app, **■ Stop**. *Events like `activate`, `tap`,
  `refresh` are logged, with links to their source component. On classic,
  "layout run" entries appear.*

**App**
- [ ] Open **App**. *The application name, routes (the current one marked
  "matches current") and controllers are shown.* Type a route such as
  `personnelview` and press **Go**. *The app navigates.* Click a route
  handler. *It opens in the editor.*

**Perf**
- [ ] **● Record**, switch views back and forth a few times, then wait a
  second. *The graph updates; "Growth since recording started" lists the
  types that grew.* On classic: *layout run timings are listed.* Stop.

**Theme**
- [ ] Switch the theme selector between System, Light, Dark and App. *App
  takes on the app's colors (for example the Material background and blue).*

**Not in production**
- [ ] Run `npm run build` (classic/modern) or `build:desktop` / `build:phone`
  (universal), then `grep -r __EXT_INSPECTOR_HOOK__ build/`. *No matches.*
  Do the same for the testing builds. *No matches, and each testing build
  finishes instead of watching.*
- [ ] Generate an app with `--no-inspector`. *No devDependency, no
  `inspector=yes` flag, and no inspector at runtime.*
- [ ] Run `localStorage.setItem('ext-inspector', 'off')` and reload. *No
  inspector.* Remove the key to restore it.

**Extension** (optional)
- [ ] `npm run build:extension`. Then in `chrome://extensions`, turn on
  Developer mode, choose **Load unpacked**, and select `extension/`. Open
  DevTools on the app. *An **Ext JS** panel shows the same UI; the picker and
  highlighting work on the page.*
