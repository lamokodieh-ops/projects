// A stand-in for the few Chrome extension APIs Prism's page script touches, so its real code can run on an ordinary
// web page. Storage lives in memory and is gone when the page closes. Nothing is sent anywhere.
(() => {
  const store = {};
  const listeners = [];
  const pick = keys => {
    if (keys == null) return { ...store };
    if (typeof keys === 'string') return keys in store ? { [keys]: store[keys] } : {};
    if (Array.isArray(keys)) return Object.fromEntries(keys.filter(k => k in store).map(k => [k, store[k]]));
    return Object.fromEntries(Object.entries(keys).map(([k, d]) => [k, k in store ? store[k] : d]));
  };
  const done = (value, cb) => {
    if (typeof cb === 'function') setTimeout(() => cb(value), 0);
    return Promise.resolve(value);
  };
  window.chrome = {
    runtime: {
      id: 'prism-demo',
      lastError: undefined,
      // the extension's background worker answers these; on this page there is none, so every answer is empty
      sendMessage(msg, cb) { return done({}, cb); },
      onMessage: { addListener() {}, removeListener() {} },
      getManifest: () => ({ version: 'demo' }),
    },
    storage: {
      local: {
        get(keys, cb) { return done(pick(keys), cb); },
        set(items, cb) {
          const changes = {};
          for (const [k, v] of Object.entries(items || {})) { changes[k] = { oldValue: store[k], newValue: v }; store[k] = v; }
          listeners.forEach(fn => { try { fn(changes, 'local'); } catch (e) { /* a listener's own error */ } });
          return done(undefined, cb);
        },
      },
      onChanged: { addListener(fn) { listeners.push(fn); }, removeListener(fn) { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); } },
    },
  };
})();
