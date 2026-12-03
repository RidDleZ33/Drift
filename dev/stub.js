/* DRIFT — headless loader (post-0-S).
   Installs the DOM/canvas stubs on globalThis, THEN loads src/main.js — the
   ESM graph reads document/window at evaluation time, so order matters
   (ARCHITECTURE §1.1 exp 2). Node 22's require() runs the ESM graph
   synchronously and returns its namespace, which replaces the old bare-name
   eval epilogue: internals come from main.js's exports.

   Module instances are cached per process; re-installing reboots the world
   (resize + resetWorld + TITLE), and the determinism replays still run each
   scenario in a fresh child process. */
const path = require('path');

const noop = () => {};
const gradient = () => ({ addColorStop: noop });
const CTX_DEFAULTS = {
  font: '', textAlign: 'left', textBaseline: 'alphabetic', fillStyle: '#000',
  strokeStyle: '#000', lineWidth: 1, globalAlpha: 1, globalCompositeOperation: 'source-over',
  shadowBlur: 0, shadowColor: '', letterSpacing: '0px', lineCap: 'butt', lineJoin: 'miter',
};
const canvasStub = {
  width: 0, height: 0, style: {}, addEventListener: noop,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
  getContext: () => {
    const state = Object.assign({}, CTX_DEFAULTS);
    const calls = { count: 0 };
    const ctx = new Proxy(state, {
      get(t, k) {
        if (k === 'createLinearGradient' || k === 'createRadialGradient') return gradient;
        if (k === 'canvas') return canvasStub;
        if (k === '__calls') return calls;
        if (k in t) { const v = t[k]; return typeof v === 'function' ? v : v; }
        return noop;
      },
      set(t, k, v) { t[k] = v; return true; },
    });
    return ctx;
  },
};
const elStub = () => ({
  classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
  textContent: '', innerHTML: '', style: {}, addEventListener: noop,
});

function install(opts = {}) {
  const els = {};
  global.document = {
    getElementById: id => (els[id] = els[id] || (id === 'game' ? canvasStub : elStub())),
    createElement: () => elStub(),
    addEventListener: noop, removeEventListener: noop,
    querySelectorAll: () => [], body: elStub(), documentElement: elStub(),
    fonts: { ready: Promise.resolve() },
  };
  global.window = global;
  global.addEventListener = noop;
  global.removeEventListener = noop;
  global.innerWidth = opts.width || 1280;
  global.innerHeight = opts.height || 720;
  global.devicePixelRatio = 1;
  global.performance = { now: () => Date.now() };
  global.requestAnimationFrame = noop;         // the harness drives the loop
  global.cancelAnimationFrame = noop;
  global.location = { hash: opts.hash || '' };
  global.AudioContext = undefined;
  global.webkitAudioContext = undefined;
  global.__canvasStub = canvasStub;
  global.__els = els;

  const M = require(path.resolve(__dirname, '../src/main.js'));
  const t = Object.assign({}, M);               // every export, by name
  t.canvasStub = canvasStub;
  t.setKeys = k => M.__drift.setKeys(k);
  t.liveContacts = () => M.contacts.slice(0, M.contactCount());
  t.liveContactN = () => M.contactCount();
  return t;
}

module.exports = { install, canvasStub };
