/* Loads ../game.js in node with just enough DOM/canvas stubbed to run the
   simulation headlessly. Returns the game's internals. */
const path = require('path');
const fs = require('fs');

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

  const src = fs.readFileSync(path.resolve(__dirname, '../game.js'), 'utf8');
  (0, eval)(src + `
;globalThis.__t = {
  Body, Rock, Ship, Bullet, world, game, W, CFG, stars, sfx, particles, sparks, rings,
  step, render, fracture, contacts, broadphase, resetWorld, startRun, toTitle,
  setKeys: __drift.setKeys, solveContact, testPair, onImpact, frame,
  liveContacts: () => contacts.slice(0, __drift.contactCount),
  liveContactN: () => __drift.contactCount,
};`);
  return globalThis.__t;
}

module.exports = { install, canvasStub };
