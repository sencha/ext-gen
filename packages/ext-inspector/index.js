'use strict';

// Webpack entry added to development builds of ext-gen apps. It installs the
// inspector agent once Ext JS is ready. Never include this in production builds.
if (typeof window !== 'undefined') {
  require('./src/boot').boot(window);
}
