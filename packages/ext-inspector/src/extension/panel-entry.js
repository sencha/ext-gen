'use strict';

/* global chrome */
// Entry for the DevTools panel page (bundled by scripts/build-extension.js).
const { createRemoteHook } = require('./bridge');
const { mountPanel } = require('../ui');

function evalInPage(expression) {
  return new Promise((resolve, reject) => {
    chrome.devtools.inspectedWindow.eval(expression, (result, exceptionInfo) => {
      if (exceptionInfo && (exceptionInfo.isException || exceptionInfo.isError)) {
        reject(new Error(exceptionInfo.value || exceptionInfo.description || 'eval failed'));
      } else {
        resolve(result);
      }
    });
  });
}

const hook = createRemoteHook({ evalInPage });
mountPanel(window, hook, document.getElementById('app'));

// A navigation replaces the page (and the agent); start over with a fresh panel.
chrome.devtools.network.onNavigated.addListener(() => {
  hook.stop();
  location.reload();
});
