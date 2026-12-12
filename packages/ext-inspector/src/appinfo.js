'use strict';

const { safe, isAlive, idOf } = require('./tree');

// Application, routes and controllers.

function handlerInfo(h) {
  const scope = h.scope;
  const name = fn => (typeof fn === 'string' ? fn : (fn && (fn.$name || fn.name)) || (fn ? '(function)' : null));
  const view = safe(() => (scope && typeof scope.getView === 'function' ? scope.getView() : null), null);
  return {
    action: name(h.action),
    before: name(h.before),
    exit: name(h.exit),
    lazy: !!h.lazy,
    single: !!h.single,
    controller: scope ? {
      className: scope.$className || null,
      view: view && isAlive(view) ? { id: idOf(view), xtype: view.xtype || null } : null
    } : null
  };
}

function routesInfo(Ext) {
  const Router = safe(() => Ext.route && Ext.route.Router, null);
  const History = safe(() => Ext.util && Ext.util.History, null);
  const token = safe(() => (History && typeof History.getToken === 'function' ? History.getToken() : null), null);
  const routes = safe(() => Router && Router.routes, null) || {};
  return {
    available: !!Router,
    token,
    routes: Object.keys(routes).map(key => {
      const r = routes[key];
      const url = safe(() => (typeof r.getUrl === 'function' ? r.getUrl() : r._url || r.url), key);
      let matches = false;
      if (token != null) {
        // recognize() is a pure regex match against the token.
        matches = !!safe(() => (typeof r.recognize === 'function' ? r.recognize(token) : false), false);
      }
      const handlers = safe(() => (typeof r.getHandlers === 'function' ? r.getHandlers() : r._handlers), []) || [];
      return {
        url,
        name: safe(() => (typeof r.getName === 'function' ? r.getName() : r._name), null),
        conditions: safe(() => (typeof r.getConditions === 'function' ? r.getConditions() : r._conditions), null) || {},
        matches,
        lastToken: r.lastToken || null,
        handlers: handlers.map(handlerInfo)
      };
    })
  };
}

function controllersInfo(Ext) {
  const out = [];
  const seen = new Set();
  safe(() => Ext.ComponentManager.getAll(), []).forEach(c => {
    const vc = isAlive(c) ? safe(() => c._controller, null) : null;
    if (!vc || seen.has(vc)) { return; }
    seen.add(vc);
    out.push({
      kind: 'view',
      className: vc.$className || null,
      view: { id: idOf(c), xtype: c.xtype || null },
      routes: Object.keys(safe(() => (vc.getRoutes ? vc.getRoutes() : vc.routes), null) || {}),
      listen: Object.keys(safe(() => (vc.getListen ? vc.getListen() : vc.listen), null) || {})
    });
  });
  const app = appInstance(Ext);
  const global = safe(() => app && app.controllers && (app.controllers.items || app.controllers.getRange && app.controllers.getRange()), null) || [];
  global.forEach(ctrl => {
    if (!ctrl || seen.has(ctrl)) { return; }
    seen.add(ctrl);
    out.push({
      kind: 'global',
      className: ctrl.$className || null,
      view: null,
      routes: Object.keys(safe(() => (ctrl.getRoutes ? ctrl.getRoutes() : ctrl.routes), null) || {}),
      listen: Object.keys(safe(() => (ctrl.getListen ? ctrl.getListen() : ctrl.listen), null) || {})
    });
  });
  return out;
}

function appInstance(Ext) {
  return safe(() => (typeof Ext.getApplication === 'function' ? Ext.getApplication() : null), null) ||
    safe(() => Ext.app.Application.instance, null);
}

function getAppInfo(Ext) {
  const app = appInstance(Ext);
  const mainView = safe(() => (app && typeof app.getMainView === 'function' ? app.getMainView() : null), null);
  return {
    application: app ? {
      className: app.$className || null,
      name: safe(() => (typeof app.getName === 'function' ? app.getName() : app.name), null),
      mainView: mainView && isAlive(mainView) ? { id: idOf(mainView), xtype: mainView.xtype || null } : null,
      defaultToken: safe(() => (typeof app.getDefaultToken === 'function' ? app.getDefaultToken() : app.defaultToken), null)
    } : null,
    routing: routesInfo(Ext),
    controllers: controllersInfo(Ext)
  };
}

// Navigates like the app would (routes run their before/action handlers).
function goToRoute(Ext, token) {
  const History = Ext.util && Ext.util.History;
  if (!History || typeof History.add !== 'function') { throw new Error('Ext.util.History is not available'); }
  History.add(String(token));
  return { ok: true };
}

module.exports = { getAppInfo, goToRoute, routesInfo, controllersInfo };
