/* Soak with spin attribution: which body kind runs away, and what touched it? */
const T = require('./stub').install({ width: 1280, height: 720, hash: '#fast' });
const { world, game, CFG, step, setKeys, fracture } = T;
function bodies() { const a = [...world.rocks, ...world.bullets]; if (world.ship) a.push(world.ship); return a; }

game.field = 1; game.score = 0; game.kills = 0; game.t = 0; game.sandbox = true;
const seedme = 12345;
let _s = seedme;
Math.random = () => { _s ^= _s << 13; _s ^= _s >>> 17; _s ^= _s << 5; _s |= 0; return (_s >>> 0) / 4294967296; };
T.resetWorld();
world.ship.invuln = 1e9;
let worst = { av: 0 };
const KEYS = ['up', 'down', 'left', 'right', 'fire'];
for (let i = 0; i < 90 * 120; i++) {
  if (i % 40 === 0) { const on = {}; for (const k of KEYS) if (Math.random() < 0.4) on[k] = true; setKeys(on); }
  step(CFG.DT);
  for (const b of bodies()) {
    const av = Math.abs(b.av);
    if (av > worst.av) {
      worst = { av, step: i, kind: b.kind, tier: b.tier, r: b.r, I: b.I, m: b.m,
        v: b.speed(), x: b.x, y: b.y, contacts: T.liveContacts().filter(c => c.a === b || c.b === b)
          .map(c => c.a.kind + '/' + c.b.kind + ' appr=' + c.approach.toFixed(1) + ' tgt=' + c.target.toFixed(1) +
            ' pen=' + c.pen.toFixed(2) + ' jn=' + (c.jn / 1).toFixed(0) + ' jt=' + (c.jt / 1).toFixed(0) +
            ' muJn=' + (CFG.MU * c.jn).toFixed(0)).join(' ;; ') };
    }
  }
}
console.log('worst spin:', JSON.stringify(worst, (k, v) => (k === 'I' || k === 'm') ? v.toExponential(3) : v, 2));
console.log('surface speed at worst:', (worst.av * worst.r).toFixed(0), 'm/s   body v:', worst.v.toFixed(0));
// distribution by kind
const byKind = {};
for (const b of bodies()) { (byKind[b.kind] = byKind[b.kind] || []).push(Math.abs(b.av).toFixed(2)); }
for (const k in byKind) console.log(k, 'bodies', byKind[k].length, 'avs', byKind[k].join(','));
