/* global chrome */
// Adds the "Ext JS" panel to DevTools. The panel itself (panel.html) connects
// to the page's inspector agent through chrome.devtools.inspectedWindow.eval.
chrome.devtools.panels.create('Ext JS', 'icons/icon16.png', 'panel.html');
