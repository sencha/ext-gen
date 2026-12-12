'use strict';

const { h } = require('preact');
// Bundlers resolve htm's ESM build ({ default: fn }); Node's require gets the CJS function.
const htmModule = require('htm');
const htm = htmModule.default || htmModule;

// JSX-like templates without a build step.
module.exports = { html: htm.bind(h), h };
