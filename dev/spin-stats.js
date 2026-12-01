/* Is the spin physical? A solver blow-up shows up as a rim speed (|w|*r) far
   above any impact speed in the world. Print peak rim speed and peak omega by
   kind over many soak runs, plus the fastest contact closing speed seen.    */
const T = require('./stub').install({ width: 1280, height: 720, hash: '#fast' });

function run(seed) {
  delete require.cache[require.resolve('./stub')];
  const t = require('./stub').install({ width: 1280, height: 720, hash: '#fast' });
  let _s = seed;
  Math.random = () => { _s ^= _s << 13; _s ^= _s >>> 17; _s ^= _s << 5; _s |= 0; return (_s >>> 0) / 4294967296; };
  const { world, game, CFG, step, setKeys, liveContacts } = t;
  game.field = 1; game.score = 0; game.kills = 0; game.t = 0; game.sandbox = true;
  t.resetWorld(); world.ship.invuln = 1e9;
  const bodies = () => { const a = [...world.rocks, ...world.bullets]; if (world.ship) a.push(world.ship); return a; };
  const out = {};
  const KEYS = ['up', 'down', 'left', 'right', 'fire'];
  let maxClose = 0;
  for (let i = 0; i < 90 * 120; i++) {
    if (i % 40 === 0) { const on = {}; for (const k of KEYS) if (Math.random() < 0.4) on[k] = true; setKeys(on); }
    step(CFG.DT);
    for (const c of liveContacts()) if (c.approach > maxClose) maxClose = c.approach;
    for (const b of bodies()) {
      const o = out[b.kind] || (out[b.kind] = { w: 0, rim: 0, rimR: 0 });
      const rim = Math.abs(b.av) * b.r;
      if (Math.abs(b.av) > o.w) { o.w = Math.abs(b.av); }
      if (rim > o.rim) { o.rim = rim; o.rimR = b.r; }
    }
  }
  out._maxClose = maxClose;
  return out;
}

const agg = {};
const N = 12;
for (let s = 1; s <= N; s++) {
  const r = run(s);
  for (const k in r) {
    if (k === '_maxClose') { agg._maxClose = Math.max(agg._maxClose || 0, r._maxClose); continue; }
    const a = agg[k] || (agg[k] = { w: 0, rim: 0, rimR: 0, wR: 0, n: 0 });
    if (r[k].w > a.w) { a.w = r[k].w; a.wR = r[k].rimR; }
    if (r[k].rim > a.rim) { a.rim = r[k].rim; a.rimR = r[k].rimR; }
    a.n++;
  }
}
console.log('runs:', N, ' fastest contact closing speed seen:', agg._maxClose.toFixed(0), 'm/s');
for (const k in agg) {
  if (k === '_maxClose') continue;
  const a = agg[k];
  console.log(' ', k.padEnd(7), 'peak |w|', a.w.toFixed(2), 'rad/s',
    '| peak rim |w|r', a.rim.toFixed(0), 'm/s (at r=' + a.rimR.toFixed(1) + 'm)',
    '| rim/close =', (a.rim / agg._maxClose).toFixed(2));
}
