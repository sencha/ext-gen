'use strict';

// Lowest Ext JS version the inspector is tested against. Older versions still
// run in best-effort mode as long as the required APIs below exist.
const MIN_SUPPORTED = '8.1.0';
const REQUIRED_APIS = ['ComponentManager', 'ComponentQuery', 'onReady', 'getCmp'];

function compareVersions(a, b) {
  const pa = String(a).split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) { return d < 0 ? -1 : 1; }
  }
  return 0;
}

function detect(Ext) {
  const warnings = [];
  let version = 'unknown';
  try {
    const v = Ext.getVersion && Ext.getVersion();
    if (v) { version = v.version || String(v); }
  } catch (e) { /* ignore */ }

  const manifest = Ext.manifest || {};
  const toolkit = manifest.toolkit ||
    (Ext.isModern ? 'modern' : Ext.isClassic ? 'classic' : 'unknown');

  const missing = REQUIRED_APIS.filter(k => !Ext[k]);
  const supported = version !== 'unknown' && compareVersions(version, MIN_SUPPORTED) >= 0;
  if (!supported) {
    warnings.push(`Ext JS ${version} is older than ${MIN_SUPPORTED}; running in best-effort mode`);
  }
  if (missing.length) {
    warnings.push(`Missing Ext APIs: ${missing.join(', ')}`);
  }

  return {
    version,
    toolkit,
    profile: manifest.profile || null,
    appName: manifest.name || null,
    supported,
    usable: missing.length === 0,
    warnings
  };
}

module.exports = { detect, compareVersions, MIN_SUPPORTED };
